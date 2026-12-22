-- 0021: GE-021 group state overview and owner-only state writes.
-- Append-only migration. No historical snapshots are created.

begin;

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
     and c.owner_id = auth.uid()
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

create or replace function public.list_campaign_character_states(p_campaign_id uuid)
returns table (
  character_id uuid,
  owner_id uuid,
  character_name text,
  current_hp integer,
  maximum_hp integer,
  current_fp integer,
  maximum_fp integer,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_member(p_campaign_id)
    or not app.has_permission(p_campaign_id, 'character.manage') then
    return;
  end if;

  return query
  select c.id, c.owner_id, c.name,
         s.current_hp,
         (c.data#>>'{attributes,st}')::integer,
         s.current_fp,
         (c.data#>>'{attributes,ht}')::integer,
         s.updated_at
    from public.characters c
    join public.character_states s on s.character_id = c.id
   where c.campaign_id = p_campaign_id
     and c.archived_at is null
   order by c.name;
end
$$;

revoke all on function public.list_campaign_character_states(uuid) from public, anon;
grant execute on function public.list_campaign_character_states(uuid) to authenticated;

commit;
