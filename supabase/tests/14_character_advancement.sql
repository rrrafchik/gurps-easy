\set ON_ERROR_STOP on
begin;
\i fixtures.sql
\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set gm '{"sub":"66666666-6666-6666-6666-666666666666"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','11111111-1111-1111-1111-111111111111','Тестовый герой','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"skills":[],"weapons":[]}},"notes":""}')
returning id as character_id \gset
reset role;

select set_config('request.jwt.claims', :'gm', true);
set local role authenticated;
select public.award_character_points(:'character_id',10,'Награда за тестовую сессию','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as first_award \gset
select public.award_character_points(:'character_id',10,'Награда за тестовую сессию','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as repeated_award \gset
select tests.assert(
 (:'first_award'::jsonb->>'id') = (:'repeated_award'::jsonb->>'id'),
 'повтор начисления с тем же ключом возвращает исходную запись'
);
select tests.assert_raises(
 format('select public.award_character_points(%L,11,%L,%L)',
  :'character_id','Другая награда','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 '22023','тот же ключ нельзя использовать с другим содержимым'
);
reset role;

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=10,
 'владелец видит полученные и свободные CP');
select public.adjust_secondary_characteristic(:'character_id','hp',1,'11111111-1111-4111-8111-111111111111');
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=8,
 'игрок самостоятельно покупает вторичную характеристику за общий CP баланс');
select tests.assert((public.get_character_sheet(:'character_id')->'data'#>>'{secondary_adjustments,hp}')::integer=1,
 'покупка вторичной характеристики применяется сразу');
select public.adjust_secondary_characteristic(:'character_id','hp',-1,'22222222-2222-4222-8222-222222222222');
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=8,
 'понижение не возвращает потраченные CP');
select tests.assert(to_regprocedure('public.purchase_secondary_adjustment(uuid,text,integer)') is null,
 'старый отдельный RPC покупки HP/FP удалён');
reset role;

select set_config('request.jwt.claims', :'gm', true);
set local role authenticated;
select tests.assert(to_regclass('public.campaign_advancement_settings') is null,
 'campaign approval policies are removed');
select tests.assert(to_regprocedure('public.request_character_advancement(uuid,text,integer,text)') is null,
 'generic advancement request RPC is removed');
reset role;

select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert_raises(
 format('select public.award_character_points(%L,%s,%L,%L)', :'character_id',1,'Самоначисление','dddddddd-dddd-4ddd-8ddd-dddddddddddd'),
 '42501','игрок не может сам начислять себе CP'
);
reset role;

select set_config('request.jwt.claims', :'stranger', true);
set local role authenticated;
select tests.assert(
 public.get_character_point_account(:'character_id') is null,
 'посторонний не получает баланс персонажа'
);
reset role;
rollback;
