\set ON_ERROR_STOP on
begin;
\i fixtures.sql

\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'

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

select tests.assert_raises(
  'select token_hash from public.campaign_invitations',
  'колонка token_hash недоступна');

select tests.assert_raises(
  format('insert into public.campaigns (owner_id, title) values (%L, %L)',
         '33333333-3333-3333-3333-333333333333', 'Самозванец'),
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
  (select count(*) from public.profiles) = 2,
  'игрок видит профили участников своей кампании');

select tests.assert(
  (select count(*) from public.campaign_members) = 2,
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
  'игрок не может менять роли напрямую');

select tests.assert_raises(
  format('select public.change_member_role(%L, %L, %L::public.campaign_role)',
         :'campaign_id', '33333333-3333-3333-3333-333333333333', 'gm'),
  'игрок не может вызвать смену роли');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L)', :'campaign_id'),
  'игрок не может создавать приглашения');

reset role;

-- 3. Владелец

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

select invitation_id as rls_inv, code as rls_code
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '1 day', 1)
\gset

select tests.assert(
  (select count(*) from public.campaign_invitations where id = :'rls_inv') = 1,
  'владелец видит своё приглашение');

select tests.assert_raises(
  'select token_hash from public.campaign_invitations',
  'хеш приглашения не читается даже владельцем');

select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'rls_code'),
  'владелец не может погасить собственный код');

reset role;

-- 4. Мастер

select set_config('request.jwt.claims', :'owner', true);
select public.change_member_role(:'campaign_id', '22222222-2222-2222-2222-222222222222', 'gm');

select set_config('request.jwt.claims', :'player', true);
set local role authenticated;

select tests.assert(
  (select count(*) from public.audit_log where campaign_id = :'campaign_id') > 0,
  'мастер видит журнал кампании');

select invitation_id as gm_inv
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '1 day', 1)
\gset

select tests.assert(
  (select count(*) from public.campaign_invitations where id = :'gm_inv') = 1,
  'мастер создаёт приглашение');

select tests.assert(
  (select count(*) from public.campaigns where id = :'campaign_id') = 1,
  'мастер видит кампанию');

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
  'anon не имеет доступа к таблицам');

select tests.assert_raises(
  format('select public.create_campaign(%L)', 'Анонимная кампания'),
  'anon не может вызывать функции');

rollback;
