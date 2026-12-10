\set ON_ERROR_STOP on
begin;
\i fixtures.sql

\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'
\set gm1 '{"sub":"66666666-6666-6666-6666-666666666666"}'
\set gm2 '{"sub":"77777777-7777-7777-7777-777777777777"}'

-- 0. Права на внутренние функции (аудит GE-004-AUD-02)

select tests.assert(
  to_regprocedure('public.is_campaign_member(uuid,uuid)') is null,
  'публичная проверка членства удалена');

select tests.assert(
  to_regprocedure('public.has_campaign_permission(uuid,uuid,text)') is null,
  'публичная проверка разрешений удалена');

select tests.assert(
  to_regprocedure('public.shares_campaign_with(uuid)') is null,
  'публичная проверка общих кампаний удалена');

select tests.assert(
  has_function_privilege('authenticated', 'app.is_member(uuid)', 'execute'),
  'authenticated может вычислять собственное членство');

select tests.assert(
  has_function_privilege('authenticated', 'app.has_permission(uuid,text)', 'execute'),
  'authenticated может вычислять собственные разрешения');

select tests.assert(
  not has_function_privilege('authenticated', 'app.is_campaign_member(uuid,uuid)', 'execute'),
  'authenticated не может проверять членство произвольного пользователя');

select tests.assert(
  not has_function_privilege('authenticated', 'app.has_campaign_permission(uuid,uuid,text)', 'execute'),
  'authenticated не может проверять разрешения произвольного пользователя');

select tests.assert(
  not has_function_privilege('anon', 'app.is_member(uuid)', 'execute'),
  'anon не может вызывать внутренние проверки');

-- 1. Посторонний пользователь

select set_config('request.jwt.claims', :'stranger', true);
set local role authenticated;

select tests.assert(
  (select count(*) from public.campaigns) = 0,
  'посторонний не видит чужую кампанию');

select tests.assert(
  (select count(*) from public.campaign_members) = 0,
  'посторонний не видит участников');

select tests.assert(
  (select count(*) from public.campaign_settings) = 0,
  'посторонний не видит настройки');

select tests.assert(
  (select count(*) from public.audit_log) = 0,
  'посторонний не видит журнал');

select tests.assert(
  (select count(*) from public.profiles) = 1,
  'посторонний видит только собственный профиль');

select tests.assert(
  app.is_member(:'campaign_id') = false,
  'посторонний не является участником');

select tests.assert_raises(
  format('select app.is_campaign_member(%L, %L)', :'campaign_id',
         '11111111-1111-1111-1111-111111111111'),
  '42501',
  'внутренняя проверка членства недоступна клиенту');

select tests.assert_raises(
  format('select app.has_campaign_permission(%L, %L, %L)', :'campaign_id',
         '11111111-1111-1111-1111-111111111111', 'campaign.edit'),
  '42501',
  'внутренняя проверка разрешений недоступна клиенту');

select tests.assert_raises(
  'select token_hash from public.campaign_invitations',
  '42501',
  'колонка token_hash недоступна');

select tests.assert_raises(
  format('insert into public.campaigns (owner_id, title) values (%L, %L)',
         '33333333-3333-3333-3333-333333333333', 'Самозванец'),
  '42501',
  'нельзя создать кампанию напрямую');

update public.campaigns set title = 'Взлом' where id = :'campaign_id';

select tests.assert(
  (select count(*) from public.campaigns where id = :'campaign_id' and title = 'Взлом') = 0,
  'посторонний не может изменить чужую кампанию');

reset role;

-- 2. Игрок

select set_config('request.jwt.claims', :'player', true);
set local role authenticated;

select tests.assert(
  (select count(*) from public.campaigns) = 1,
  'игрок видит свою кампанию');

select tests.assert(
  app.is_member(:'campaign_id') = true,
  'игрок числится участником');

select tests.assert(
  (select count(*) from public.profiles) = 4,
  'игрок видит профили четырёх участников');

select tests.assert(
  (select count(*) from public.campaign_members) = 4,
  'игрок видит список участников');

select tests.assert(
  (select count(*) from public.campaign_invitations) = 0,
  'игрок не видит приглашения');

select tests.assert(
  (select count(*) from public.audit_log) = 0,
  'игрок не видит журнал');

update public.campaigns set title = 'Взлом' where id = :'campaign_id';

select tests.assert(
  (select title from public.campaigns where id = :'campaign_id') = 'Тестовая кампания',
  'игрок не может переименовать кампанию');

update public.campaign_settings set settings = '{"hacked": true}'::jsonb
 where campaign_id = :'campaign_id';

select tests.assert(
  (select settings from public.campaign_settings where campaign_id = :'campaign_id') = '{}'::jsonb,
  'игрок не может менять настройки');

select tests.assert_raises(
  format('update public.campaign_members set role = %L where campaign_id = %L',
         'gm', :'campaign_id'),
  '42501',
  'игрок не может менять роли напрямую');

select tests.assert_raises(
  format('select public.change_member_role(%L, %L, %L::public.campaign_role)',
         :'campaign_id', '66666666-6666-6666-6666-666666666666', 'player'),
  '42501',
  'игрок не может вызвать смену роли');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L)', :'campaign_id'),
  '42501',
  'игрок не может создавать приглашения');

reset role;

-- 3. Мастер

select set_config('request.jwt.claims', :'gm1', true);
set local role authenticated;

select tests.assert(
  (select count(*) from public.audit_log where campaign_id = :'campaign_id') > 0,
  'мастер видит журнал кампании');

select tests.assert(
  (select count(*) from public.profiles) = 4,
  'мастер видит профили участников');

select invitation_id as gm_inv
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '1 day', 1)
\gset

select tests.assert(
  (select count(*) from public.campaign_invitations where id = :'gm_inv') = 1,
  'мастер создаёт приглашение игрока');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L, %L::public.campaign_role)',
         :'campaign_id', 'gm'),
  '42501',
  'мастер не может создать приглашение мастера');

select tests.assert_raises(
  'select token_hash from public.campaign_invitations',
  '42501',
  'хеш приглашения не читается даже мастером');

select tests.assert_raises(
  format('select public.change_member_role(%L, %L, %L::public.campaign_role)',
         :'campaign_id', '22222222-2222-2222-2222-222222222222', 'gm'),
  '42501',
  'мастер не может менять роли');

reset role;

-- 4. Владелец

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;

select tests.assert(
  (select count(*) from public.audit_log
    where campaign_id = :'campaign_id' and action = 'campaign.created') = 1,
  'владелец видит журнал кампании');

update public.campaigns set title = 'Переименовано' where id = :'campaign_id';

select tests.assert(
  (select title from public.campaigns where id = :'campaign_id') = 'Переименовано',
  'владелец может переименовать кампанию');

update public.campaign_settings set settings = '{"optionalRules": []}'::jsonb
 where campaign_id = :'campaign_id';

select tests.assert(
  (select settings from public.campaign_settings where campaign_id = :'campaign_id')
    = '{"optionalRules": []}'::jsonb,
  'владелец может менять настройки');

select invitation_id as owner_inv, code as owner_code
  from public.create_campaign_invitation(:'campaign_id', 'gm', interval '1 day', 1)
\gset

select tests.assert(:'owner_code' is not null, 'владелец создаёт приглашение мастера');

select tests.assert_raises(
  'select token_hash from public.campaign_invitations',
  '42501',
  'хеш приглашения не читается даже владельцем');

reset role;

-- 5. service_role обходит RLS

set local role service_role;
select tests.assert(
  (select count(*) from public.campaigns) = 1,
  'service_role видит данные всех кампаний');
reset role;

-- 6. anon не имеет доступа

set local role anon;
select tests.assert_raises(
  'select count(*) from public.campaigns',
  '42501',
  'anon не имеет доступа к таблицам');

select tests.assert_raises(
  format('select public.create_campaign(%L)', 'Анонимная кампания'),
  '42501',
  'anon не может вызывать функции');

select tests.assert_raises(
  format('select app.is_member(%L)', :'campaign_id'),
  '42501',
  'anon не может вызывать внутренние проверки');

rollback;
