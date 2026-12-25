-- 0031: include purchased and GM manual secondary adjustments in campaign HP/FP overview.
-- Append-only migration. Preserve the existing narrow, GM-only RPC contract.

begin;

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
         (c.data#>>'{attributes,st}')::integer
           + coalesce((c.data#>>'{secondary_adjustments,hp}')::integer,0)
           + coalesce((c.data#>>'{secondary_manual_adjustments,hp}')::integer,0),
         s.current_fp,
         (c.data#>>'{attributes,ht}')::integer
           + coalesce((c.data#>>'{secondary_adjustments,fp}')::integer,0)
           + coalesce((c.data#>>'{secondary_manual_adjustments,fp}')::integer,0),
         s.updated_at
    from public.characters c
    join public.character_states s on s.character_id = c.id
   where c.campaign_id = p_campaign_id
     and c.archived_at is null
   order by c.name;
end
$$;

commit;
