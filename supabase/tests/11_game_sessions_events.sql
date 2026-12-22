\set ON_ERROR_STOP on
begin;
\i fixtures.sql

\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'

select tests.assert(
  not has_table_privilege('authenticated', 'public.game_sessions', 'select')
  and not has_table_privilege('authenticated', 'public.session_events', 'select')
  and not has_table_privilege('authenticated', 'public.session_events', 'delete'),
  'сессии и история событий доступны только через RPC и физически неизменяемы клиентом'
);

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
insert into public.characters(campaign_id, owner_id, name, data)
values (:'campaign_id', '11111111-1111-1111-1111-111111111111', 'Session owner',
  '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'::jsonb)
returning id as session_owner_character \gset

select (public.create_game_session(:'campaign_id', 'Сцена 1')->>'id')::uuid as game_session_id \gset
select tests.assert(public.get_game_session(:'game_session_id')->>'status' = 'planned', 'новая сессия получает planned статус');
select tests.assert(public.transition_game_session(:'game_session_id', 'start')->>'status' = 'active', 'владелец начинает сессию');
select (public.create_game_session(:'campaign_id', 'Сцена 2')->>'id')::uuid as second_game_session_id \\gset
select tests.assert(public.get_game_session(:'second_game_session_id')->>'status' = 'planned', 'несколько запланированных сессий разрешены');
select tests.assert_raises(
  format('select public.transition_game_session(%L, %L)', :'second_game_session_id', 'start'),
  '23505', 'в кампании нельзя запустить вторую активную сессию'
);
update public.characters set data = '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[{"id":"weapon-1","name":"Сабля","kind":"weapon","notes":""}],"notes":""}'::jsonb
 where id = :'session_owner_character';
select tests.assert(
  public.update_character_state(:'session_owner_character', 1, 7, 5, '{}', '[]')->>'version' = '2',
  'состояние персонажа обновляется отдельно перед игровой записью'
);
select (public.append_session_event(:'game_session_id', :'session_owner_character', 'weapon_used',
  '{"outcome":"hit"}', '{"weapon":{"name":"Сабля","damage":"2d cut"},"skill":"Фехтование"}')->>'id')::uuid as original_event_id \gset
update public.characters set data = '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'::jsonb
 where id = :'session_owner_character';
select tests.assert(
  public.get_character_sheet(:'session_owner_character')->'data'->'equipment' = '[]'::jsonb
  and public.get_character_state(:'session_owner_character')->>'current_hp' = '7',
  'изменение предметов не перезаписывает историю или состояние'
);
reset role;

select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert_raises(
  format('select public.create_game_session(%L, %L)', :'campaign_id', 'Чужая сессия'),
  '42501', 'игрок без character.manage не создаёт сессию'
);
select tests.assert_raises(
  format('select public.append_session_event(%L, %L, %L, %L::jsonb, %L::jsonb)',
    :'game_session_id', :'session_owner_character', 'weapon_used', '{}', '{}'),
  '42501', 'игрок не пишет событие для чужого персонажа'
);
select tests.assert(
  public.list_session_events(:'game_session_id')->0->'snapshot' = '{}'::jsonb,
  'исторический снимок скрыт от участника, который его не создавал'
);
select tests.assert_raises(
  format('select public.cancel_session_event(%L, %L)', :'game_session_id', :'original_event_id'),
  '42501', 'участник не отменяет чужое событие'
);
insert into public.characters(campaign_id, owner_id, name, data)
values (:'campaign_id', '22222222-2222-2222-2222-222222222222', 'Session player',
  '{"schema_version":1,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"notes":""}'::jsonb)
returning id as session_player_character \gset
select tests.assert(
  public.append_session_event(:'game_session_id', :'session_player_character', 'note_added', '{"text":"готов"}', '{}')->>'event_type' = 'note_added',
  'участник добавляет событие для своего персонажа'
);
reset role;

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
select tests.assert(
  public.cancel_session_event(:'game_session_id', :'original_event_id')->>'event_type' = 'event_cancelled',
  'автор отменяет запись отдельным событием'
);
select tests.assert(
  jsonb_array_length(public.list_session_events(:'game_session_id')) = 3
  and public.list_session_events(:'game_session_id') @> '[{"event_type":"weapon_used","snapshot":{"weapon":{"name":"Сабля","damage":"2d cut"},"skill":"Фехтование"}}]'::jsonb
  and public.get_character_state(:'session_owner_character')->>'current_hp' = '7',
  'снимок удалённого предмета остаётся в append-only истории, отмена не откатывает состояние'
);
select tests.assert_raises(
  format('select public.cancel_session_event(%L, %L)', :'game_session_id', :'original_event_id'),
  '23505', 'повторная отмена блокируется'
);
select tests.assert(public.transition_game_session(:'game_session_id', 'end')->>'status' = 'ended', 'владелец завершает сессию');
select tests.assert_raises(
  format('select public.append_session_event(%L, %L, %L, %L::jsonb, %L::jsonb)',
    :'game_session_id', :'session_owner_character', 'late_event', '{}', '{}'),
  '42501', 'после завершения сессии новые игровые события не добавляются'
);
reset role;

select set_config('request.jwt.claims', :'stranger', true);
set local role authenticated;
select tests.assert(public.get_game_session(:'game_session_id') is null, 'посторонний не читает сессию');
select tests.assert(public.list_session_events(:'game_session_id') is null, 'посторонний не читает историю событий');
reset role;
rollback;
