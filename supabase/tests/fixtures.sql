-- fixtures.sql
-- Общие тестовые данные. Выполняется внутри транзакции теста.

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'owner@example.test',    '{"display_name":"Владелец"}'),
  ('22222222-2222-2222-2222-222222222222', 'player@example.test',   '{"display_name":"Игрок"}'),
  ('33333333-3333-3333-3333-333333333333', 'stranger@example.test', '{"display_name":"Посторонний"}'),
  ('44444444-4444-4444-4444-444444444444', 'guest1@example.test',   '{"display_name":"Гость 1"}'),
  ('55555555-5555-5555-5555-555555555555', 'guest2@example.test',   '{"display_name":"Гость 2"}'),
  ('66666666-6666-6666-6666-666666666666', 'gm1@example.test',      '{"display_name":"Мастер 1"}'),
  ('77777777-7777-7777-7777-777777777777', 'gm2@example.test',      '{"display_name":"Мастер 2"}'),
  ('88888888-8888-8888-8888-888888888888', 'guest3@example.test',   '{"display_name":"Гость 3"}')
on conflict (id) do nothing;

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);

select id as campaign_id from public.create_campaign('Тестовая кампания', 'Кратко', 'Описание')
\gset

insert into public.campaign_members (campaign_id, user_id, role) values
  (:'campaign_id', '66666666-6666-6666-6666-666666666666', 'gm'),
  (:'campaign_id', '77777777-7777-7777-7777-777777777777', 'gm'),
  (:'campaign_id', '22222222-2222-2222-2222-222222222222', 'player');

select set_config('request.jwt.claims', '', true);
