-- 0001_init.sql
-- Базовая схема GURPS Easy 2.
-- Требует Supabase (auth.users) либо supabase/tests/bootstrap.sql для обычного PostgreSQL.

-- 1. Типы

do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where t.typname = 'campaign_role' and n.nspname = 'public') then
    create type public.campaign_role as enum ('owner', 'gm', 'player');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where t.typname = 'campaign_status' and n.nspname = 'public') then
    create type public.campaign_status as enum ('draft', 'active', 'paused', 'archived');
  end if;
end
$$;

-- 2. Общие функции

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- 3. Профили

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null
    check (char_length(btrim(display_name)) between 1 and 80),
  locale text not null default 'ru'
    check (locale in ('ru', 'en')),
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Игрок'
    )
  )
  on conflict (id) do nothing;
  return new;
end
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- 4. Кампании

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  title text not null
    check (char_length(btrim(title)) between 1 and 120),
  summary text
    check (summary is null or char_length(summary) <= 280),
  description text
    check (description is null or char_length(description) <= 10000),
  status public.campaign_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create index idx_campaigns_owner on public.campaigns (owner_id);
create index idx_campaigns_status_updated on public.campaigns (status, updated_at desc);
create index idx_campaigns_active_owner on public.campaigns (owner_id)
  where archived_at is null;

create trigger campaigns_set_updated_at
before update on public.campaigns
for each row execute function public.set_updated_at();

-- 5. Участники

create table public.campaign_members (
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.campaign_role not null,
  joined_at timestamptz not null default now(),
  removed_at timestamptz,
  invited_by uuid references public.profiles (id) on delete set null,
  primary key (campaign_id, user_id),
  check (removed_at is null or removed_at >= joined_at)
);

create unique index idx_campaign_members_one_owner
  on public.campaign_members (campaign_id)
  where role = 'owner' and removed_at is null;

create index idx_campaign_members_user_active
  on public.campaign_members (user_id)
  where removed_at is null;

create index idx_campaign_members_campaign_active
  on public.campaign_members (campaign_id)
  where removed_at is null;

-- 6. Разрешения

create table public.permissions (
  code text primary key
    check (code ~ '^[a-z]+(\.[a-z_]+)+$'),
  description text not null
);

create table public.role_permissions (
  role public.campaign_role not null,
  permission_code text not null
    references public.permissions (code) on delete cascade,
  primary key (role, permission_code)
);

-- 7. Настройки кампании

create table public.campaign_settings (
  campaign_id uuid primary key
    references public.campaigns (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb
    check (jsonb_typeof(settings) = 'object'),
  version integer not null default 1
    check (version > 0),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create or replace function public.bump_campaign_settings_version()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end
$$;

create trigger campaign_settings_bump_version
before update on public.campaign_settings
for each row execute function public.bump_campaign_settings_version();

-- 8. Приглашения

create table public.campaign_invitations (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null
    references public.campaigns (id) on delete cascade,
  created_by uuid not null
    references public.profiles (id) on delete cascade,
  role public.campaign_role not null
    check (role <> 'owner'),
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  max_uses integer not null default 1
    check (max_uses between 1 and 1000),
  used_count integer not null default 0
    check (used_count >= 0 and used_count <= max_uses),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at > created_at)
);

create index idx_campaign_invitations_campaign
  on public.campaign_invitations (campaign_id, created_at desc);
create index idx_campaign_invitations_active
  on public.campaign_invitations (expires_at)
  where revoked_at is null;

-- 9. Журнал действий

create table public.audit_log (
  id bigint generated always as identity primary key,
  campaign_id uuid references public.campaigns (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_audit_log_campaign on public.audit_log (campaign_id, created_at desc);
create index idx_audit_log_actor on public.audit_log (actor_id, created_at desc);

-- 10. Базовые гранты

grant usage on schema public to anon, authenticated, service_role;
