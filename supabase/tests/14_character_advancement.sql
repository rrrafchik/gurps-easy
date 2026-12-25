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
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"skills":[],"weapons":[]}},"notes":""}')
returning id as character_id \gset
reset role;

select set_config('request.jwt.claims', :'gm', true);
set local role authenticated;
select public.award_character_points(:'character_id',10,'Награда за тестовую сессию');
reset role;

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=10,
 'владелец видит полученные и свободные CP');
select tests.assert_raises(
 format('select public.purchase_secondary_adjustment(%L,%L,%s)', :'character_id','hp',1),
 '42501','старый RPC прямой покупки закрыт для authenticated: повышение идёт через заявку мастеру');
select tests.assert((public.get_character_point_account(:'character_id')->>'available')::integer=10,
 'запрещённый прямой вызов не списывает CP');
select tests.assert(
 (public.get_character_sheet(:'character_id')->'data'->'secondary_adjustments') is null,
 'запрещённый прямой вызов не меняет карточку');
reset role;
select set_config('request.jwt.claims', :'gm', true);
set local role authenticated;
select public.set_campaign_advancement_policy(:'campaign_id','{"secondary":"approval"}'::jsonb);
select tests.assert_raises(
 format('select public.set_campaign_advancement_policy(%L,%L::jsonb)', :'campaign_id','{"secondary":"self"}'),
 '22023','политика secondary не может включать самостоятельную покупку без мастера');
reset role;
select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
select tests.assert_raises(
 format('select public.purchase_secondary_adjustment(%L,%L,%s)', :'character_id','fp',1),
 '42501','старый RPC прямой покупки недоступен даже при изменении campaign policy'
);
reset role;
select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert_raises(
 format('select public.award_character_points(%L,%s,%L)', :'character_id',1,'Самоначисление'),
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
