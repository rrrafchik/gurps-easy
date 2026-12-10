\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select tests.assert(
  (select count(*) from pg_type t
     join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'campaign_role') = 1,
  'тип campaign_role существует');

select tests.assert(
  (select count(*) from information_schema.tables
    where table_schema = 'public'
      and table_name in ('profiles', 'campaigns', 'campaign_members', 'permissions',
                         'role_permissions', 'campaign_settings', 'campaign_invitations',
                         'audit_log')) = 8,
  'созданы все 8 таблиц');

select tests.assert(
  (select display_name from public.profiles
    where id = '11111111-1111-1111-1111-111111111111') = 'Владелец',
  'профиль создаётся триггером при регистрации');

select tests.assert_raises(
  $$update public.campaigns set title = repeat('x', 121) where owner_id = '11111111-1111-1111-1111-111111111111'$$,
  'название длиннее 120 символов отклоняется');

select tests.assert_raises(
  $$update public.campaigns set summary = repeat('x', 281)$$,
  'краткое описание длиннее 280 символов отклоняется');

select tests.assert_raises(
  format(
    'insert into public.campaign_members (campaign_id, user_id, role) values (%L, %L, %L)',
    :'campaign_id', '22222222-2222-2222-2222-222222222222', 'owner'
  ),
  'второй владелец кампании запрещён');

select tests.assert_raises(
  format(
    'insert into public.campaign_invitations (campaign_id, created_by, role, token_hash, expires_at) '
    'values (%L, %L, %L, sha256(convert_to(%L, %L)), now() + interval %L)',
    :'campaign_id', '11111111-1111-1111-1111-111111111111', 'owner', 'ABCDEFGHJK', 'UTF8', '1 day'
  ),
  'приглашение с ролью owner запрещено');

update public.profiles
   set updated_at = now() - interval '1 day'
 where id = '11111111-1111-1111-1111-111111111111';

update public.profiles
   set display_name = 'Владелец 2'
 where id = '11111111-1111-1111-1111-111111111111';

select tests.assert(
  (select updated_at from public.profiles
    where id = '11111111-1111-1111-1111-111111111111') > now() - interval '1 hour',
  'триггер обновляет updated_at');

update public.campaign_settings
   set settings = '{"optionalRules": []}'::jsonb
 where campaign_id = :'campaign_id';

select tests.assert(
  (select version from public.campaign_settings where campaign_id = :'campaign_id') = 2,
  'версия настроек увеличивается при изменении');

select tests.assert(
  (select count(*) from public.role_permissions
    where role = 'owner' and permission_code = 'campaign.roles.manage') = 1,
  'матрица прав владельца заполнена');

select tests.assert(
  (select count(*) from public.role_permissions where role = 'player') = 2,
  'у игрока ровно два разрешения');

rollback;
