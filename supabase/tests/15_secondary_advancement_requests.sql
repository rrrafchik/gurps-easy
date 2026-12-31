\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Элара','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as character_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'character_id',50,'Награда для тестов развития','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
select public.create_game_session(:'campaign_id','Сессия вторичных характеристик') as session_payload \gset
select (:'session_payload'::jsonb->>'id') as session_id \gset
select public.transition_game_session(:'session_id','start');
reset role;

-- A player can directly adjust secondary characteristics; positive changes spend CP immediately.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.adjust_secondary_characteristic(:'character_id','hp',1,'11111111-1111-4111-8111-111111111111') as hp_purchase \gset
select tests.assert((:'hp_purchase'::jsonb->>'cost')::integer=2,'+1 HP costs 2 CP');
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=48,
  'HP purchase immediately spends CP without GM approval');
select tests.assert((public.get_character_sheet(:'character_id')->'data'#>>'{secondary_adjustments,hp}')::numeric=1,
  'HP increase immediately updates the character sheet');
select tests.assert(
  (public.adjust_secondary_characteristic(:'character_id','hp',1,'11111111-1111-4111-8111-111111111111')->>'new_value')::numeric
    = (:'hp_purchase'::jsonb->>'new_value')::numeric,
  'retry with the same idempotency key does not apply the increase twice'
);
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=48,
  'idempotent retry does not spend CP twice');

-- Decrease is immediate and never refunds previously spent CP.
select public.adjust_secondary_characteristic(:'character_id','hp',-1,'22222222-2222-4222-8222-222222222222');
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=48,
  'decreasing HP does not refund CP');
select tests.assert((public.get_character_point_account(:'character_id')->>'spent')::integer=2,
  'spent CP remains in the immutable ledger after decrease');
select tests.assert((public.get_character_sheet(:'character_id')->'data'#>>'{secondary_adjustments,hp}')::numeric=0,
  'decrease immediately restores the previous HP adjustment without refund');

-- Increasing again is a new purchase and must be paid again.
select public.adjust_secondary_characteristic(:'character_id','hp',1,'33333333-3333-4333-8333-333333333333');
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=46,
  're-purchasing a previously decreased HP level costs CP again');

select tests.assert((public.adjust_secondary_characteristic(:'character_id','fp',1,'44444444-4444-4444-8444-444444444444')->>'cost')::integer=3,
  '+1 FP costs 3 CP');
select tests.assert((public.adjust_secondary_characteristic(:'character_id','will',1,'55555555-5555-4555-8555-555555555555')->>'cost')::integer=5,
  '+1 Will costs 5 CP');
select tests.assert((public.adjust_secondary_characteristic(:'character_id','per',1,'66666666-6666-4666-8666-666666666666')->>'cost')::integer=5,
  '+1 Per costs 5 CP');
select tests.assert((public.adjust_secondary_characteristic(:'character_id','basicSpeed',1,'77777777-7777-4777-8777-777777777777')->>'new_value')::numeric=5.25,
  'Basic Speed increases by 0.25');
select tests.assert((public.adjust_secondary_characteristic(:'character_id','basicMove',1,'88888888-8888-4888-8888-888888888888')->>'cost')::integer=5,
  '+1 Basic Move costs 5 CP');
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=23,
  'all secondary increases are charged to the shared CP pool');

insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Герой без очков','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as low_character_id \gset

-- The player cannot bypass the paid RPC with a direct REST-style update.
select tests.assert_raises(
  format('update public.characters set data=%L::jsonb where id=%L',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{"hp":99},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}',:'character_id'),
  '42501','owner cannot directly PATCH paid secondary adjustments'
);
select tests.assert_raises(
  format('update public.characters set data=%L::jsonb where id=%L',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":11,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{"hp":1},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}',:'character_id'),
  '42501','owner cannot directly PATCH primary attributes'
);
reset role;

-- GM receives notifications and cannot bypass the CP workflow with a direct stat edit.
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert(
  jsonb_array_length(public.list_campaign_notifications(:'campaign_id'))=8,
  'GM receives notifications for every secondary increase and decrease'
);
select tests.assert(
  jsonb_array_length(public.list_session_events(:'session_id'))=8,
  'secondary increases and decreases are recorded in the active session journal'
);
select public.transition_game_session(:'session_id','end');
select tests.assert(auth.uid()='66666666-6666-6666-6666-666666666666'::uuid,
  'GM JWT identity is active');
select tests.assert(app.has_permission(:'campaign_id','character.manage'),
  'GM retains character.manage permission');
select tests.assert(has_column_privilege('authenticated','public.characters','data','update'),
  'GM has the ordinary character data update grant');
select tests.assert_raises(
  format('update public.characters set data=jsonb_set(data,%L,%L::jsonb,true) where id=%L',
    '{secondary_manual_adjustments}','{"hp":2}',:'character_id'),
  '42501','GM progression changes must use the CP workflow rather than manual stat patches'
);
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=23,
  'GM cannot change the player CP balance through a stat patch');

select public.award_character_points(:'low_character_id',1,'Минимальный баланс','ffffffff-ffff-4fff-8fff-ffffffffffff');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
  format('select public.adjust_secondary_characteristic(%L,%L,%s,%L)',
    :'low_character_id','will',1,'99999999-9999-4999-8999-999999999999'),
  '22023','insufficient CP blocks an increase without GM review'
);
reset role;

select tests.assert(to_regclass('public.campaign_advancement_settings') is null,
  'campaign-level approval and disabled policy table has been removed');
select tests.assert(to_regprocedure('public.request_secondary_character_advancement(uuid,text)') is null,
  'secondary approval request RPC has been removed');
select tests.assert(to_regprocedure('public.review_secondary_character_advancement(uuid,boolean)') is null,
  'secondary GM review RPC has been removed');
reset role;
rollback;
