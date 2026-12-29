\set ON_ERROR_STOP on
begin;
\i fixtures.sql

\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'
\set gm1 '{"sub":"66666666-6666-6666-6666-666666666666"}'

select set_config('request.jwt.claims', :'owner', true);
-- Seed fixture as the migration/test owner; access is tested under client roles below.
insert into public.characters (campaign_id, owner_id, name, concept, data)
values (
  :'campaign_id', '11111111-1111-1111-1111-111111111111',
  'Секретная Элара', 'Секретная концепция',
  '{"schema_version":2,"background":{"concept":"тайна","age":"99","appearance":"тайна","languages":"тайна"},"attributes":{"st":15,"dx":14,"iq":13,"ht":12},"secondary_adjustments":{"hp":4,"fp":2,"will":1,"per":0,"basicSpeed":0.5,"basicMove":1},"secondary_manual_adjustments":{"hp":2,"fp":1},"skills":[{"id":"s1","name":"Скрытый навык","notes":""}],"advantages":[{"id":"a1","name":"Скрытое преимущество","notes":""}],"disadvantages":[{"id":"d1","name":"Скрытый недостаток","notes":""}],"equipment":[{"id":"e1","name":"Скрытая рапира","kind":"weapon","notes":""}],"combat":{"quick_access":{"skills":["s1"],"weapons":["e1"]}},"notes":"Секретные заметки"}'::jsonb
)
returning id as private_character_id \gset
update public.characters
   set visible_sections = '{"general":false,"attributes":false,"skills":false,"advantages":false,"disadvantages":false,"combat":false,"equipment":false,"notes":false}'::jsonb
 where id = :'private_character_id';

-- A campaign member receives only visible sections and masked identity.
select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert(
  public.get_character_sheet(:'private_character_id')->>'name' = 'Персонаж · личность скрыта'
  and public.get_character_sheet(:'private_character_id')->>'concept' = '',
  'RPC скрывает имя и концепцию при закрытом general'
);
select tests.assert(
  not (public.get_character_sheet(:'private_character_id')->'data' ? 'background')
  and not (public.get_character_sheet(:'private_character_id')->'data' ? 'attributes')
  and not (public.get_character_sheet(:'private_character_id')->'data' ? 'secondary_adjustments')
  and not (public.get_character_sheet(:'private_character_id')->'data' ? 'secondary_manual_adjustments')
  and not (public.get_character_sheet(:'private_character_id')->'data' ? 'skills')
  and not (public.get_character_sheet(:'private_character_id')->'data' ? 'advantages')
  and not (public.get_character_sheet(:'private_character_id')->'data' ? 'disadvantages')
  and not (public.get_character_sheet(:'private_character_id')->'data' ? 'combat')
  and not (public.get_character_sheet(:'private_character_id')->'data' ? 'equipment')
  and not (public.get_character_sheet(:'private_character_id')->'data' ? 'notes'),
  'RPC не возвращает ни один скрытый раздел'
);
select tests.assert_raises(
  'select data from public.characters',
  '42501',
  'прямое чтение полного JSONB запрещено'
);
select tests.assert_raises(
  'select name, concept from public.characters',
  '42501',
  'прямое чтение личности запрещено'
);
select tests.assert(
  (select count(*) from public.list_campaign_characters(:'campaign_id')) = 1
  and (select name from public.list_campaign_characters(:'campaign_id') limit 1)
      = 'Персонаж · личность скрыта',
  'список кампании также маскирует личность'
);
reset role;

-- Combat may be visible while the source sections are hidden; linked IDs must not leak.
select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
update public.characters
   set visible_sections = '{"general":true,"attributes":true,"skills":false,"advantages":true,"disadvantages":true,"combat":true,"equipment":false,"notes":true}'::jsonb
 where id = :'private_character_id';
reset role;
select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert(
  public.get_character_sheet(:'private_character_id')->'data' ? 'combat'
  and not (public.get_character_sheet(:'private_character_id')->'data'->'combat'->'quick_access' ? 'skills')
  and not (public.get_character_sheet(:'private_character_id')->'data'->'combat'->'quick_access' ? 'weapons'),
  'быстрые ссылки не раскрываются, если разделы-источники скрыты'
);
reset role;

-- Owner and GM keep full access through the RPC.
select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
select tests.assert(
  public.get_character_sheet(:'private_character_id')->'data'->'attributes'->>'st' = '15'
  and public.get_character_sheet(:'private_character_id')->'data'->'notes' = '"Секретные заметки"'::jsonb,
  'владелец получает полный лист независимо от настроек видимости'
);
reset role;

select set_config('request.jwt.claims', :'gm1', true);
set local role authenticated;
select tests.assert(
  public.get_character_sheet(:'private_character_id')->'data'->'skills'->0->>'name' = 'Скрытый навык',
  'GM получает полный лист независимо от настроек видимости'
);
reset role;

-- A non-member receives no record and cannot invoke direct table reads.
select set_config('request.jwt.claims', :'stranger', true);
set local role authenticated;
select tests.assert(
  public.get_character_sheet(:'private_character_id') is null
  and (select count(*) from public.list_campaign_characters(:'campaign_id')) = 0,
  'посторонний не получает персонажа через RPC'
);
reset role;

-- A player may not use a crafted direct REST-style SELECT to bypass the RPC.
select tests.assert(
  not has_function_privilege('anon', 'public.get_character_sheet(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.get_character_sheet(uuid)', 'execute'),
  'RPC чтения доступен только авторизованным пользователям'
);

rollback;
