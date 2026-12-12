-- 0010_characters.sql
-- GE-016.1: character records, role permissions, RLS and narrow client grants.
-- Append-only migration. Existing migrations and campaign data are untouched.

begin;

create table public.characters (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  concept text not null default '' check (char_length(concept) <= 500),
  data jsonb not null default '{}'::jsonb
    check (jsonb_typeof(data) = 'object'),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create index idx_characters_campaign_active
  on public.characters (campaign_id, updated_at desc)
  where archived_at is null;
create index idx_characters_owner_active
  on public.characters (owner_id, updated_at desc)
  where archived_at is null;

create or replace function public.bump_character_version()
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

create trigger characters_bump_version
before update on public.characters
for each row execute function public.bump_character_version();

alter table public.characters enable row level security;

insert into public.permissions (code, description) values
  ('character.create', 'Создание собственного персонажа в кампании'),
  ('character.manage', 'Управление персонажами участников кампании')
on conflict (code) do update set description = excluded.description;

insert into public.role_permissions (role, permission_code) values
  ('owner', 'character.create'),
  ('owner', 'character.manage'),
  ('gm', 'character.create'),
  ('gm', 'character.manage'),
  ('player', 'character.create')
on conflict (role, permission_code) do nothing;

create policy characters_select on public.characters
  for select to authenticated
  using (
    archived_at is null
    and app.is_member(campaign_id)
  );

create policy characters_insert on public.characters
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and app.has_permission(campaign_id, 'character.create')
    and exists (
      select 1 from public.campaigns c
      where c.id = campaign_id and c.archived_at is null
    )
  );

create policy characters_update on public.characters
  for update to authenticated
  using (
    owner_id = auth.uid()
    or app.has_permission(campaign_id, 'character.manage')
  )
  with check (
    owner_id = auth.uid()
    or app.has_permission(campaign_id, 'character.manage')
  );

-- Clients may edit only descriptive fields and the JSON payload.
-- Identity, ownership, version, timestamps and archive state stay server-controlled.
grant select on public.characters to authenticated;
grant insert (campaign_id, owner_id, name, concept, data)
  on public.characters to authenticated;
grant update (name, concept, data)
  on public.characters to authenticated;

commit;
