\set ON_ERROR_STOP on
begin;
\i fixtures.sql
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Элара','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as character_id \gset

select tests.assert_raises(
  format(
    'insert into public.characters(campaign_id,owner_id,name,concept,data) values (%L,%L,%L,%L,%L::jsonb)',
    :'campaign_id','22222222-2222-2222-2222-222222222222','Персонаж с бесплатным улучшением','',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{"hp":1},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'
  ),
  '42501','игрок не может создать персонажа с бесплатной secondary-корректировкой'
);
select tests.assert_raises(
  format(
    'insert into public.characters(campaign_id,owner_id,name,concept,data) values (%L,%L,%L,%L,%L::jsonb)',
    :'campaign_id','22222222-2222-2222-2222-222222222222','Персонаж с ручным улучшением','',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_manual_adjustments":{"hp":2},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'
  ),
  '42501','игрок не может создать персонажа с ручной secondary-корректировкой'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'character_id',50,'Награда для тестов развития');
reset role;

-- Owner requests +HP. No CP is spent until the GM approves.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
-- A normal editor save may materialize legacy zero defaults; this must remain allowed.
update public.characters set data=
  '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{"hp":0,"fp":0,"will":0,"per":0,"basicSpeed":0,"basicMove":0},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb
where id=:'character_id';
select (public.request_secondary_character_advancement(:'character_id','hp')->>'id') as hp_request \gset
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=50,
  'ожидающая заявка не списывает CP');
select tests.assert_raises(
  format('select public.request_secondary_character_advancement(%L,%L)', :'character_id','hp'),
  '23505','нельзя создать две ожидающие заявки на одну характеристику'
);
select tests.assert_raises(
  format('update public.characters set data=%L::jsonb where id=%L',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{"hp":1,"fp":0,"will":0,"per":0,"basicSpeed":0,"basicMove":0},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}',:'character_id'),
  '42501','владелец не может обойти заявку прямым PATCH secondary_adjustments'
);
select tests.assert_raises(
  format('update public.characters set data=%L::jsonb where id=%L',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{"hp":0,"fp":0,"will":0,"per":0,"basicSpeed":0,"basicMove":0},"secondary_manual_adjustments":{"hp":0,"fp":0,"will":1,"per":0,"basicSpeed":0,"basicMove":0},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}',:'character_id'),
  '42501','владелец не может менять и ручные корректировки мастера'
);
select tests.assert_raises(
  format('update public.characters set data=jsonb_set(data,%L,%L::jsonb,true) where id=%L',
    '{attributes,st}','30',:'character_id'),
  '42501','владелец не может напрямую менять базовую ST через PATCH'
);
update public.characters set name='Элара обновлена',concept='Разрешённое описание'
 where id=:'character_id';
select tests.assert(
  public.get_character_sheet(:'character_id')->>'name'='Элара обновлена'
  and public.get_character_sheet(:'character_id')->>'concept'='Разрешённое описание',
  'разрешённое редактирование имени и концепции остаётся доступным'
);
select tests.assert(jsonb_array_length(public.list_character_secondary_advancement_requests(:'character_id'))=1,
  'владелец видит историю собственных заявок');
reset role;

-- GM sees the request in campaign context and approves it atomically.
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert(jsonb_array_length(public.list_campaign_secondary_advancement_requests(:'campaign_id'))=1,
  'мастер видит ожидающую заявку кампании');
select public.review_secondary_character_advancement(:'hp_request',true);
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=48,
  'одобрение списывает ровно 2 CP');
select tests.assert((public.get_character_sheet(:'character_id')->'data'#>>'{secondary_adjustments,hp}')::numeric=1,
  'одобрение применяет +1 HP к карточке');
reset role;

-- FP, Will, Basic Speed and Basic Move use the agreed costs and steps.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
with requested as (
  select public.request_secondary_character_advancement(:'character_id','fp') as payload
)
select payload->>'id' as fp_request, (payload->>'cost')::integer as fp_cost from requested \gset
select tests.assert(:fp_cost=3,'стоимость +1 FP равна 3 CP');
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.review_secondary_character_advancement(:'fp_request',true);
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
with requested as (
  select public.request_secondary_character_advancement(:'character_id','will') as payload
)
select payload->>'id' as will_request, (payload->>'cost')::integer as will_cost from requested \gset
select tests.assert(:will_cost=5,'стоимость +1 Will равна 5 CP');
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.review_secondary_character_advancement(:'will_request',true);
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
with requested as (
  select public.request_secondary_character_advancement(:'character_id','basicSpeed') as payload
)
select payload->>'id' as speed_request, (payload->>'requested_value')::numeric as speed_value from requested \gset
select tests.assert(:speed_value=5.25,'Basic Speed повышается шагом 0.25');
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.review_secondary_character_advancement(:'speed_request',true);

-- Cross the Basic Speed floor using both paid and GM-manual speed adjustments.
update public.characters
   set data='{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":11},"secondary_adjustments":{"hp":1,"fp":1,"will":1,"per":0,"basicSpeed":0.25,"basicMove":0},"secondary_manual_adjustments":{"basicSpeed":0.5,"basicMove":1},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb
 where id=:'character_id';
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
with requested as (
  select public.request_secondary_character_advancement(:'character_id','basicMove') as payload
)
select payload->>'id' as move_request,
       (payload->>'cost')::integer as move_cost,
       (payload->>'previous_value')::numeric as move_previous,
       (payload->>'requested_value')::numeric as move_requested
  from requested \gset
select tests.assert(:move_cost=5,'стоимость +1 Basic Move равна 5 CP');
select tests.assert(:move_previous=7 and :move_requested=8,
  'Basic Move учитывает paid/manual Basic Speed до округления и ручную корректировку Move');
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.review_secondary_character_advancement(:'move_request',true);
reset role;

-- A Basic Speed change that crosses the integer floor invalidates a pending Basic Move request.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select (public.request_secondary_character_advancement(:'character_id','basicMove')->>'id') as stale_move_request \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
update public.characters
   set data='{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":11},"secondary_adjustments":{"hp":1,"fp":1,"will":1,"per":0,"basicSpeed":0.25,"basicMove":1},"secondary_manual_adjustments":{"basicSpeed":1.5,"basicMove":1},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb
 where id=:'character_id';
select tests.assert_raises(
  format('select public.review_secondary_character_advancement(%L,true)', :'stale_move_request'),
  '22023','изменение Basic Speed, меняющее Basic Move, делает заявку устаревшей'
);
select public.review_secondary_character_advancement(:'stale_move_request',false);
reset role;

-- Stale requests cannot be approved after a GM changes the underlying attribute.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select (public.request_secondary_character_advancement(:'character_id','per')->>'id') as per_request \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
update public.characters set data=
  '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{"hp":1,"fp":1,"will":1,"per":0,"basicSpeed":0.25,"basicMove":1},"secondary_manual_adjustments":{"hp":0,"fp":0,"will":0,"per":1,"basicSpeed":0,"basicMove":0},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb
where id=:'character_id';
select tests.assert_raises(
  format('select public.review_secondary_character_advancement(%L,true)', :'per_request'),
  '22023','устаревшую заявку нельзя одобрить после ручной корректировки мастера'
);
select public.review_secondary_character_advancement(:'per_request',false);
select tests.assert((public.get_character_sheet(:'character_id')->'data'#>>'{secondary_adjustments,per}')::numeric=0,
  'ручная корректировка не меняет оплаченные улучшения');
select tests.assert((public.get_character_sheet(:'character_id')->'data'#>>'{secondary_manual_adjustments,per}')::numeric=1,
  'ручная корректировка хранится отдельно от покупных улучшений');
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=30,
  'отклонение и устаревшая заявка не списывают CP');
reset role;

-- A second character demonstrates approval-time balance revalidation.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Герой с малым балансом','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as low_character_id \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'low_character_id',5,'Ограниченный баланс');
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
with requested as (
  select public.request_secondary_character_advancement(:'low_character_id','will') as payload
)
select payload->>'id' as low_will_request from requested \gset
with requested as (
  select public.request_secondary_character_advancement(:'low_character_id','per') as payload
)
select payload->>'id' as low_per_request from requested \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.review_secondary_character_advancement(:'low_will_request',true);
select tests.assert_raises(
  format('select public.review_secondary_character_advancement(%L,true)', :'low_per_request'),
  '22023','мастер не может одобрить вторую заявку при недостаточном остатке CP'
);
select public.review_secondary_character_advancement(:'low_per_request',false);
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
  format('select public.request_secondary_character_advancement(%L,%L)', :'low_character_id','basicSpeed'),
  '22023','игрок не может подать новую заявку без достаточного баланса'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
set local role authenticated;
select tests.assert(
  public.list_character_secondary_advancement_requests(:'character_id') is null,
  'посторонний не может читать заявки персонажа'
);
reset role;
rollback;
