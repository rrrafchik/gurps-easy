\set ON_ERROR_STOP on
begin;
\i fixtures.sql

\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'

select tests.assert(
  has_table_privilege('authenticated', 'public.character_states', 'select') = false
  and has_table_privilege('authenticated', 'public.character_states', 'update') = false,
  'состояние недоступно напрямую через таблицу'
);

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
insert into public.characters (campaign_id, owner_id, name, data)
values (:'campaign_id', '11111111-1111-1111-1111-111111111111', 'State test',
  '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":13,"dx":10,"iq":10,"ht":11},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'::jsonb)
returning id as state_character_id \gset

select tests.assert(
  public.get_character_state(:'state_character_id')->>'current_hp' = '13'
  and public.get_character_state(:'state_character_id')->>'current_fp' = '11'
  and public.get_character_state(:'state_character_id')->>'version' = '1',
  'состояние создаётся вместе с персонажем и использует ST/HT'
);

select tests.assert(
  public.update_character_state(:'state_character_id', 1, 8, 4, '{"arm":"hurt"}', '[{"id":"c1"}]')->>'version' = '2',
  'владелец обновляет HP, FP и состояния с ожидаемой версией'
);
select tests.assert(
  public.get_character_state(:'state_character_id')->>'current_hp' = '8'
  and public.get_character_state(:'state_character_id')->>'current_fp' = '4',
  'RPC чтения возвращает обновлённое состояние'
);
select tests.assert(
  public.get_character_sheet(:'state_character_id')->'data'->'attributes'->>'st' = '13'
  and public.get_character_sheet(:'state_character_id')->>'version' = '1',
  'изменение состояния не меняет постоянную карточку и её версию'
);
select tests.assert(
  public.update_character_state(:'state_character_id', 1, 6, 3, '{}', '[]') is null,
  'устаревшая версия отклоняется без частичного изменения'
);
select tests.assert_raises(
  format('select public.update_character_state(%L, 2, 1, 0, %L::jsonb, %L::jsonb)', :'state_character_id', '[]', '[]'),
  '22023', 'неверный формат состояния частей тела отклоняется'
);
reset role;

select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert(
  public.get_character_state(:'state_character_id')->>'current_hp' = '8',
  'участник читает текущее состояние видимых атрибутов'
);
select tests.assert(
  public.update_character_state(:'state_character_id', 2, 5, 2, '{}', '[]') is null,
  'игрок не меняет состояние чужого персонажа'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert(
  (select count(*) from public.list_campaign_character_states(:'campaign_id')) = 1,
  'GM with character.manage can view the campaign HP/FP overview'
);
update public.characters
   set data = jsonb_set(
     jsonb_set(data,'{secondary_adjustments}','{"hp":2,"fp":3}'::jsonb,true),
     '{secondary_manual_adjustments}','{"hp":1,"fp":-1}'::jsonb,true)
 where id = :'state_character_id';
select tests.assert(
  (select maximum_hp from public.list_campaign_character_states(:'campaign_id') where character_id = :'state_character_id') = 16
  and (select maximum_fp from public.list_campaign_character_states(:'campaign_id') where character_id = :'state_character_id') = 13,
  'GM campaign overview includes purchased and manual secondary HP/FP adjustments'
);
select tests.assert(
  public.update_character_state(:'state_character_id', 2, 5, 2, '{}', '[]') is null,
  'GM cannot edit another owner character current HP/FP'
);
reset role;

-- Seed the two adjustment layers as the test database owner; the RPC under test remains GM-only.
update public.characters
   set data = jsonb_set(
     jsonb_set(data,'{secondary_adjustments}','{"hp":2,"fp":3}'::jsonb,true),
     '{secondary_manual_adjustments}','{"hp":1,"fp":-1}'::jsonb,true)
 where id = :'state_character_id';
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert(
  (select maximum_hp from public.list_campaign_character_states(:'campaign_id') where character_id = :'state_character_id') = 16
  and (select maximum_fp from public.list_campaign_character_states(:'campaign_id') where character_id = :'state_character_id') = 13,
  'GM campaign overview includes purchased and manual secondary HP/FP adjustments'
);
reset role;

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
update public.characters
   set visible_sections = jsonb_set(visible_sections, '{combat}', 'false'::jsonb)
 where id = :'state_character_id';
reset role;
select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert(
  public.get_character_state(:'state_character_id')->'body_state' = '{}'::jsonb
  and public.get_character_state(:'state_character_id')->'conditions' = '[]'::jsonb,
  'состояния тела и условия фильтруются при скрытом combat'
);
reset role;

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
update public.characters
   set visible_sections = jsonb_set(visible_sections, '{attributes}', 'false'::jsonb)
 where id = :'state_character_id';
reset role;

select set_config('request.jwt.claims', :'stranger', true);
set local role authenticated;
select tests.assert(public.get_character_state(:'state_character_id') is null, 'посторонний не читает состояние');
reset role;
select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert(public.get_character_state(:'state_character_id') is null, 'HP/FP скрыты при скрытых attributes');
reset role;
rollback;
