\set ON_ERROR_STOP on
begin;
\i fixtures.sql
\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'

select set_config('request.jwt.claims', :'owner', true);
insert into public.characters(campaign_id, owner_id, name, data)
values (:'campaign_id','22222222-2222-2222-2222-222222222222','Roll player',
 '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'::jsonb)
returning id as roll_character_id \gset
set local role authenticated;
select (public.create_game_session(:'campaign_id','Roll session')->>'id')::uuid as roll_session_id \gset
select public.transition_game_session(:'roll_session_id','start');
select (public.create_roll_request(:'roll_session_id', :'roll_character_id',
 'skill','Фехтование',13,-1,2,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'id')::uuid as physical_request_id \gset
select tests.assert(
 (public.create_roll_request(:'roll_session_id', :'roll_character_id',
 'skill','Фехтование',13,-1,2,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'id')::uuid = :'physical_request_id',
 'повторный запрос с тем же idempotency key не создаёт дубликат'
);
reset role;

select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert_raises(
 format('select public.submit_roll_request(%L,%L,%L,%L)', :'physical_request_id', :'roll_character_id','physical',19),
 '22023', 'физический результат вне 3–18 отклоняется'
);
select tests.assert(
 (public.submit_roll_request(:'physical_request_id', :'roll_character_id','physical',11)->>'rolled_total')::integer = 11,
 'игрок отправляет сумму физических 3d6 для своего персонажа'
);
select tests.assert(
 public.list_session_rolls(:'roll_session_id')->0->>'target' = '12'
 and public.list_session_rolls(:'roll_session_id')->0->'private_modifier' = 'null'::jsonb
 and public.list_session_rolls(:'roll_session_id')->0->'success' = 'null'::jsonb
 and public.list_session_rolls(:'roll_session_id')->0->'margin' = 'null'::jsonb,
 'игрок видит только открытую цель и не получает скрытый модификатор, исход или маржу'
);
reset role;

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
select tests.assert(
 public.list_session_rolls(:'roll_session_id')->0->>'target' = '14'
 and public.list_session_rolls(:'roll_session_id')->0->>'private_modifier' = '2'
 and public.list_session_rolls(:'roll_session_id')->0->>'success' = 'true'
 and public.list_session_rolls(:'roll_session_id')->0->>'margin' = '3',
 'GM видит полную цель, скрытый модификатор, исход и маржу'
);
select (public.create_roll_request(:'roll_session_id', :'roll_character_id',
 'attack','Атака мечом',12,0,0,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')->>'id')::uuid as digital_request_id \gset
reset role;

select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select public.submit_roll_request(:'digital_request_id', :'roll_character_id','digital',null);
select tests.assert(
 jsonb_array_length(public.list_session_rolls(:'roll_session_id')) = 2,
 'оба способа броска доступны в одном журнале запросов'
);
select tests.assert(
 (public.list_session_rolls(:'roll_session_id')->0->'dice') = 'null'::jsonb,
 'игрок не получает серверные грани электронного броска'
);
select (public.create_self_attribute_roll(:'roll_session_id', :'roll_character_id','dx',0,
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc')->>'id')::uuid as self_request_id \\gset
select tests.assert(
 (public.submit_roll_request(:'self_request_id', :'roll_character_id','digital',null)->>'status') = 'submitted',
 'игрок самостоятельно инициирует проверку характеристики своего персонажа'
);
reset role;

select set_config('request.jwt.claims', :'stranger', true);
set local role authenticated;
select tests.assert(public.list_session_rolls(:'roll_session_id') is null,
 'посторонний не получает список бросков');
reset role;
rollback;
