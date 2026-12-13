\set ON_ERROR_STOP on
begin;
\i fixtures.sql

\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'
\set gm1 '{"sub":"66666666-6666-6666-6666-666666666666"}'

-- Schema, grants and permission dictionary.
select tests.assert(
  to_regclass('public.characters') is not null,
  'таблица персонажей существует'
);
select tests.assert(
  not has_table_privilege('authenticated', 'public.characters', 'SELECT')
  and has_column_privilege('authenticated', 'public.characters', 'id', 'SELECT')
  and not has_column_privilege('authenticated', 'public.characters', 'data', 'SELECT')
  and not has_column_privilege('authenticated', 'public.characters', 'name', 'SELECT')
  and has_column_privilege('authenticated', 'public.characters', 'campaign_id', 'INSERT')
  and has_column_privilege('authenticated', 'public.characters', 'owner_id', 'INSERT')
  and has_column_privilege('authenticated', 'public.characters', 'name', 'UPDATE')
  and has_column_privilege('authenticated', 'public.characters', 'data', 'UPDATE')
  and has_column_privilege('authenticated', 'public.characters', 'visible_sections', 'SELECT')
  and has_column_privilege('authenticated', 'public.characters', 'visible_sections', 'UPDATE'),
  'authenticated имеет только необходимые колоночные права'
);
select tests.assert(
  not has_table_privilege('authenticated', 'public.characters', 'DELETE'),
  'authenticated не может физически удалять персонажей'
);
select tests.assert(
  not has_function_privilege('authenticated', 'public.bump_character_version()', 'execute'),
  'клиент не может вызывать trigger function напрямую'
);
select tests.assert(
  (select count(*) from public.permissions where code in ('character.create','character.manage')) = 2,
  'разрешения персонажей зарегистрированы'
);
select tests.assert(
  has_function_privilege('authenticated', 'public.has_campaign_permission(uuid,text)', 'execute')
  and not has_function_privilege('anon', 'public.has_campaign_permission(uuid,text)', 'execute'),
  'RPC проверки разрешений доступен только authenticated'
);

-- Owner creates the first character.
select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
select tests.assert(app.has_permission(:'campaign_id', 'character.create'), 'owner может создавать персонажей');
select tests.assert(app.has_permission(:'campaign_id', 'character.manage'), 'owner может управлять персонажами');
select tests.assert(
  public.has_campaign_permission(:'campaign_id', 'character.create'),
  'публичный RPC проверяет разрешение текущего владельца'
);
insert into public.characters (campaign_id, owner_id, name, concept, data)
values (:'campaign_id', '11111111-1111-1111-1111-111111111111',
        'Элара', 'Следопыт', '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":11,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'::jsonb)
returning id as owner_character_id \gset
select tests.assert(
  (select version from public.characters where id = :'owner_character_id') = 1,
  'новый персонаж начинается с версии 1'
);
select tests.assert(
  (select bool_and(value = 'true'::jsonb) from jsonb_each((select visible_sections from public.characters where id = :'owner_character_id'))),
  'новый персонаж изначально открыт во всех разделах'
);
select tests.assert_raises(
  format(
    'insert into public.characters (campaign_id, owner_id, name, data) values (%L, %L, %L, %L::jsonb)',
    :'campaign_id', '11111111-1111-1111-1111-111111111111', 'Некорректный лист',
    '{"schema_version":1,"background":{},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'
  ),
  '23514',
  'БД отклоняет лист без обязательных строковых полей биографии'
);

select tests.assert_raises(
  format(
    'insert into public.characters (campaign_id, owner_id, name, data) values (%L, %L, %L, %L::jsonb)',
    :'campaign_id', '11111111-1111-1111-1111-111111111111', 'Некорректная характеристика',
    '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":"10","dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'
  ),
  '23514',
  'БД отклоняет строковое значение характеристики вместо числа'
);

select tests.assert_raises(
  format(
    'insert into public.characters (campaign_id, owner_id, name, data) values (%L, %L, %L, %L::jsonb)',
    :'campaign_id', '11111111-1111-1111-1111-111111111111', 'Некорректная запись',
    '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[{"id":"s1","name":"","notes":""}],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'
  ),
  '23514',
  'БД отклоняет структурированную запись с пустым названием'
);

update public.characters
set data = '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":11,"iq":10,"ht":10},"skills":[{"id":"skill-1","name":"Фехтование","notes":"Заметка"}],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'::jsonb
where id = :'owner_character_id';
select tests.assert(
  public.get_character_sheet(:'owner_character_id')->'data'->'skills'->0->>'name' = 'Фехтование',
  'владелец получает данные листа через защищённый RPC'
);

reset role;

-- Player may create and update their own character, but not another user's.
select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert(app.has_permission(:'campaign_id', 'character.create'), 'player может создавать персонажей');
select tests.assert(not app.has_permission(:'campaign_id', 'character.manage'), 'player не имеет character.manage');
select tests.assert(
  not public.has_campaign_permission(:'campaign_id', 'character.manage'),
  'публичный RPC не выдаёт игроку права мастера'
);
insert into public.characters (campaign_id, owner_id, name, data)
values (:'campaign_id', '22222222-2222-2222-2222-222222222222',
        'Бран', '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":12,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'::jsonb)
returning id as player_character_id \gset

update public.characters set name = 'Бран Защитник'
where id = :'player_character_id';
update public.characters
set visible_sections = jsonb_set(visible_sections, '{disadvantages}', 'false'::jsonb)
where id = :'player_character_id';
select tests.assert(
  (select visible_sections->>'disadvantages' = 'false' from public.characters where id = :'player_character_id'),
  'владелец персонажа может скрыть отдельный раздел'
);
select tests.assert(
  (select version = 2 from public.characters where id = :'player_character_id'),
  'изменение видимости не конфликтует с версией игрового листа'
);
select tests.assert(
  (select version from public.characters where id = :'player_character_id') = 2,
  'триггер увеличивает версию при сохранении'
);

select tests.assert_raises(
  format('insert into public.characters (campaign_id, owner_id, name) values (%L, %L, %L)',
    :'campaign_id', '11111111-1111-1111-1111-111111111111', 'Чужой'),
  '42501',
  'player не может создать персонажа с чужим owner_id'
);

select tests.assert_raises(
  format('update public.characters set owner_id = %L where id = %L',
    '11111111-1111-1111-1111-111111111111', :'player_character_id'),
  '42501',
  'player не может менять owner_id'
);
select tests.assert_raises(
  format('update public.characters set version = 99 where id = %L', :'player_character_id'),
  '42501',
  'player не может менять version'
);

update public.characters set name = 'Подмена'
where id = :'owner_character_id';
update public.characters
set visible_sections = jsonb_set(visible_sections, '{equipment}', 'false'::jsonb)
where id = :'owner_character_id';
select tests.assert(
  (public.get_character_sheet(:'owner_character_id')->>'name' = 'Элара'
   and public.get_character_sheet(:'owner_character_id')->'visible_sections'->>'equipment' = 'true'),
  'player не может изменить чужого персонажа или его видимость'
);
reset role;

-- GM may manage characters belonging to campaign members.
select set_config('request.jwt.claims', :'gm1', true);
set local role authenticated;
select tests.assert(app.has_permission(:'campaign_id', 'character.manage'), 'GM имеет character.manage');
update public.characters set concept = 'Изменено мастером'
where id = :'player_character_id';
select tests.assert(
  public.get_character_sheet(:'player_character_id')->>'concept' = 'Изменено мастером',
  'GM может изменить персонажа участника'
);
reset role;

-- Stranger cannot read or modify campaign characters.
select set_config('request.jwt.claims', :'stranger', true);
set local role authenticated;
select tests.assert(
  (select count(id) from public.characters) = 0,
  'посторонний не видит персонажей кампании'
);
select tests.assert(
  not public.has_campaign_permission(:'campaign_id', 'character.create'),
  'публичный RPC возвращает false для постороннего'
);
update public.characters set name = 'Взлом'
where id = :'owner_character_id';
reset role;

-- Removed member loses access even if they still own a character.
select set_config('request.jwt.claims', :'owner', true);
update public.campaign_members
set removed_at = now()
where campaign_id = :'campaign_id'
  and user_id = '22222222-2222-2222-2222-222222222222';
select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert(
  (select count(id) from public.characters where id = :'player_character_id') = 0,
  'удалённый участник теряет доступ к своему персонажу'
);
reset role;

rollback;
