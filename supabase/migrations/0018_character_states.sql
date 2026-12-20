-- GE-019.7: persistent, versioned play state, separate from character data.
-- Append-only migration. State changes do not mutate public.characters.data.

begin;

create table public.character_states (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null unique references public.characters(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  current_hp integer not null,
  current_fp integer not null,
  body_state jsonb not null default '{}'::jsonb check (jsonb_typeof(body_state) = 'object'),
  conditions jsonb not null default '[]'::jsonb check (jsonb_typeof(conditions) = 'array'),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);

create index character_states_campaign_idx on public.character_states(campaign_id);
alter table public.character_states enable row level security;
revoke all on public.character_states from anon, authenticated;
grant all on public.character_states to service_role;

create or replace function public.initialize_character_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hp integer;
  v_fp integer;
begin
  v_hp := (new.data#>>'{attributes,st}')::integer;
  v_fp := (new.data#>>'{attributes,ht}')::integer;
  insert into public.character_states(character_id, campaign_id, current_hp, current_fp)
  values (new.id, new.campaign_id, v_hp, v_fp);
  return new;
end
$$;

revoke all on function public.initialize_character_state() from public, anon, authenticated, service_role;
grant execute on function public.initialize_character_state() to service_role;
create trigger characters_initialize_state
after insert on public.characters
for each row execute function public.initialize_character_state();

create or replace function public.get_character_state(p_character_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_state public.character_states%rowtype;
  v_character public.characters%rowtype;
  v_can_see_all boolean;
begin
  select c.* into v_character from public.characters c
   where c.id = p_character_id and c.archived_at is null;
  if not found or not app.is_member(v_character.campaign_id) then return null; end if;
  select s.* into v_state from public.character_states s where s.character_id = p_character_id;
  if not found then return null; end if;
  v_can_see_all := v_character.owner_id = auth.uid()
    or app.has_permission(v_character.campaign_id, 'character.manage');
  if not v_can_see_all and v_character.visible_sections->>'attributes' <> 'true' then return null; end if;
  return jsonb_build_object(
    'id', v_state.id, 'character_id', v_state.character_id,
    'current_hp', v_state.current_hp, 'current_fp', v_state.current_fp,
    'body_state', case when v_can_see_all or v_character.visible_sections->>'combat' = 'true' then v_state.body_state else '{}'::jsonb end,
    'conditions', case when v_can_see_all or v_character.visible_sections->>'combat' = 'true' then v_state.conditions else '[]'::jsonb end,
    'version', v_state.version, 'updated_at', v_state.updated_at
  );
end
$$;

create or replace function public.update_character_state(
  p_character_id uuid,
  p_expected_version integer,
  p_current_hp integer,
  p_current_fp integer,
  p_body_state jsonb,
  p_conditions jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.character_states%rowtype;
begin
  if auth.uid() is null or p_expected_version < 1
    or jsonb_typeof(p_body_state) is distinct from 'object'
    or jsonb_typeof(p_conditions) is distinct from 'array' then
    raise exception 'Некорректное состояние персонажа' using errcode = '22023';
  end if;
  update public.character_states s
     set current_hp = p_current_hp, current_fp = p_current_fp,
         body_state = p_body_state, conditions = p_conditions,
         version = s.version + 1, updated_at = now()
    from public.characters c
   where s.character_id = p_character_id and c.id = s.character_id
     and c.archived_at is null
     and (c.owner_id = auth.uid() or app.has_permission(c.campaign_id, 'character.manage'))
     and s.version = p_expected_version
  returning s.* into v_state;
  if not found then return null; end if;
  return jsonb_build_object(
    'id', v_state.id, 'character_id', v_state.character_id,
    'current_hp', v_state.current_hp, 'current_fp', v_state.current_fp,
    'body_state', v_state.body_state, 'conditions', v_state.conditions,
    'version', v_state.version, 'updated_at', v_state.updated_at
  );
end
$$;

revoke all on function public.get_character_state(uuid) from public, anon;
revoke all on function public.update_character_state(uuid, integer, integer, integer, jsonb, jsonb) from public, anon;
grant execute on function public.get_character_state(uuid) to authenticated, service_role;
grant execute on function public.update_character_state(uuid, integer, integer, integer, jsonb, jsonb) to authenticated, service_role;

commit;
