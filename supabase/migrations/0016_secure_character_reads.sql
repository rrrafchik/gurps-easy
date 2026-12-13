-- 0016_secure_character_reads.sql
-- GE-019.3: prevent direct REST reads of character payloads and filter them server-side.

begin;

-- Remove the broad table-level SELECT inherited from migration 0010.
-- Clients retain only columns needed to target and safely update their own rows.
revoke select on table public.characters from anon, authenticated;
grant select (
  id,
  campaign_id,
  owner_id,
  visible_sections,
  version,
  created_at,
  updated_at,
  archived_at
) on public.characters to authenticated;

create or replace function public.list_campaign_characters(p_campaign_id uuid)
returns table (
  id uuid,
  campaign_id uuid,
  owner_id uuid,
  name text,
  concept text,
  visible_sections jsonb,
  version integer,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.id,
    c.campaign_id,
    c.owner_id,
    case
      when c.owner_id = auth.uid()
        or app.has_permission(c.campaign_id, 'character.manage')
        or c.visible_sections ->> 'general' = 'true'
      then c.name
      else 'Персонаж · личность скрыта'
    end,
    case
      when c.owner_id = auth.uid()
        or app.has_permission(c.campaign_id, 'character.manage')
        or c.visible_sections ->> 'general' = 'true'
      then c.concept
      else ''
    end,
    c.visible_sections,
    c.version,
    c.created_at,
    c.updated_at
  from public.characters c
  where c.campaign_id = p_campaign_id
    and c.archived_at is null
    and app.is_member(c.campaign_id)
  order by c.updated_at desc;
$$;

create or replace function public.get_character_sheet(p_character_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_character public.characters%rowtype;
  v_can_see_all boolean;
  v_data jsonb;
  v_general_visible boolean;
begin
  select c.*
    into v_character
    from public.characters c
   where c.id = p_character_id
     and c.archived_at is null;

  if not found or not app.is_member(v_character.campaign_id) then
    return null;
  end if;

  v_can_see_all :=
    v_character.owner_id = auth.uid()
    or app.has_permission(v_character.campaign_id, 'character.manage');

  v_general_visible :=
    v_can_see_all or v_character.visible_sections ->> 'general' = 'true';

  v_data := v_character.data;

  if not v_can_see_all then
    if v_character.visible_sections ->> 'general' = 'false' then
      v_data := v_data - 'background';
    end if;
    if v_character.visible_sections ->> 'attributes' = 'false' then
      v_data := v_data - 'attributes';
    end if;
    if v_character.visible_sections ->> 'skills' = 'false' then
      v_data := v_data - 'skills';
    end if;
    if v_character.visible_sections ->> 'advantages' = 'false' then
      v_data := v_data - 'advantages';
    end if;
    if v_character.visible_sections ->> 'disadvantages' = 'false' then
      v_data := v_data - 'disadvantages';
    end if;
    if v_character.visible_sections ->> 'equipment' = 'false' then
      v_data := v_data - 'equipment';
    end if;
    if v_character.visible_sections ->> 'notes' = 'false' then
      v_data := v_data - 'notes';
    end if;
  end if;

  return jsonb_build_object(
    'id', v_character.id,
    'campaign_id', v_character.campaign_id,
    'owner_id', v_character.owner_id,
    'name', case when v_general_visible then v_character.name else 'Персонаж · личность скрыта' end,
    'concept', case when v_general_visible then v_character.concept else '' end,
    'data', v_data,
    'visible_sections', v_character.visible_sections,
    'version', v_character.version,
    'created_at', v_character.created_at,
    'updated_at', v_character.updated_at
  );
end
$$;

revoke all on function public.list_campaign_characters(uuid) from public, anon;
revoke all on function public.get_character_sheet(uuid) from public, anon;
grant execute on function public.list_campaign_characters(uuid) to authenticated;
grant execute on function public.get_character_sheet(uuid) to authenticated;

commit;
