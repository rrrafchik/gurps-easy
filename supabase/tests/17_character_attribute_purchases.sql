\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Покупатель','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as purchased_character_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'purchased_character_id',10,'Тестовый бюджет','12121212-1212-4212-8212-121212121212');
select public.create_game_session(:'campaign_id','Сессия для покупки') as session_payload \gset
select (:'session_payload'::jsonb->>'id') as session_id \gset
select public.transition_game_session(:'session_id','start');
reset role;

-- A primary attribute purchase applies immediately and notifies the GM without a policy.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.adjust_character_attribute(:'purchased_character_id','st',1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as st_purchase \gset
select tests.assert((:'st_purchase'::jsonb->>'cost')::integer=10,'ST +1 costs 10 CP');
select tests.assert((public.get_character_sheet(:'purchased_character_id')->'data'#>>'{attributes,st}')::integer=11,
  'ST purchase applies immediately without GM review');
select tests.assert((public.get_character_point_account(:'purchased_character_id')->>'available')::integer=0,
  'ST purchase spends the exact CP amount');
select tests.assert(
  (public.adjust_character_attribute(:'purchased_character_id','st',1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'new_value')::integer=11,
  'retry with the same idempotency key does not apply the purchase twice'
);
select tests.assert((public.get_character_point_account(:'purchased_character_id')->>'spent')::integer=10,
  'idempotent retry does not double-spend CP');
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert(
  jsonb_array_length(public.list_campaign_notifications(:'campaign_id'))=1,
  'GM receives a persistent notification for every player progression change'
);
select (public.list_campaign_notifications(:'campaign_id')->0->>'id') as notification_id \gset
select tests.assert(public.mark_campaign_notification_read(:'notification_id'),
  'GM can mark a progression notification as read');
select tests.assert(
  (public.list_campaign_notifications(:'campaign_id')->0->>'read_at') is not null,
  'notification read state is persisted'
);
select public.award_character_points(:'purchased_character_id',20,'Дополнительный бюджет для DX','13131313-1313-4313-8313-131313131313');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.adjust_character_attribute(:'purchased_character_id','dx',1,'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
select tests.assert(
  (public.get_character_sheet(:'purchased_character_id')->'data'#>>'{attributes,dx}')::integer=11,
  'DX purchase applies immediately'
);
select public.adjust_character_attribute(:'purchased_character_id','st',-1,'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
select tests.assert(
  (public.get_character_sheet(:'purchased_character_id')->'data'#>>'{attributes,st}')::integer=10,
  'primary attribute decrease applies immediately'
);
select tests.assert((public.get_character_point_account(:'purchased_character_id')->>'available')::integer=0,
  'decreasing a primary attribute does not refund CP');
select tests.assert((public.get_character_point_account(:'purchased_character_id')->>'spent')::integer=30,
  'spent primary CP remains in the immutable ledger after decrease');
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert(
  jsonb_array_length(public.list_campaign_notifications(:'campaign_id'))=3,
  'each increase and decrease creates a GM notification'
);
select tests.assert(
  jsonb_array_length(public.list_session_events(:'session_id'))=3,
  'all primary progression changes appear in the active session journal'
);
select public.transition_game_session(:'session_id','end');
reset role;

-- Direct owner PATCH remains blocked; GM manual attribute edits remain allowed.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
  format('update public.characters set data=%L::jsonb where id=%L',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":15,"dx":11,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}', :'purchased_character_id'),
  '42501','owner cannot bypass the purchase RPC by directly patching ST'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert_raises(
  format('update public.characters set data=%L::jsonb where id=%L',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":12,"dx":11,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}',
    :'purchased_character_id'),
  '42501','GM also uses CP awards rather than directly editing progression stats'
);
select tests.assert(to_regclass('public.campaign_advancement_settings') is null,
  'campaign-level approval and disabled policy table has been removed');
select tests.assert(to_regprocedure('public.set_campaign_advancement_policy(uuid,jsonb)') is null,
  'campaign approval policy RPC has been removed');
reset role;

rollback;
