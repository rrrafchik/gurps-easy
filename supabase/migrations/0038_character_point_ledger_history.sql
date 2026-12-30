-- 0038: read-only, role-filtered CP ledger history for character owners and GMs.
begin;

create or replace function public.list_character_point_ledger(
  p_character_id uuid,
  p_limit integer default 50
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $ledger$
declare
  v_character public.characters%rowtype;
begin
  if auth.uid() is null or p_character_id is null
    or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Некорректный запрос истории CP' using errcode = '22023';
  end if;

  select * into v_character
  from public.characters
  where id = p_character_id and archived_at is null;

  if not found or not app.is_member(v_character.campaign_id) then
    return null;
  end if;

  if v_character.owner_id is distinct from auth.uid()
    and not app.has_permission(v_character.campaign_id, 'character.manage') then
    raise exception 'Недостаточно прав для просмотра истории CP' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', entry.id,
        'entry_type', entry.entry_type,
        'category', entry.category,
        'delta', entry.delta,
        'description', entry.description,
        'created_at', entry.created_at
      )
      order by entry.created_at desc, entry.id desc
    )
    from (
      select l.id, l.entry_type, l.category, l.delta, l.description, l.created_at
      from public.character_point_ledger l
      where l.character_id = p_character_id
      order by l.created_at desc, l.id desc
      limit p_limit
    ) entry
  ), '[]'::jsonb);
end
$ledger$;

revoke all on function public.list_character_point_ledger(uuid, integer) from public, anon, authenticated;
grant execute on function public.list_character_point_ledger(uuid, integer) to authenticated, service_role;

commit;
