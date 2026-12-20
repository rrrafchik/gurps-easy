-- GE-019.6: accept schema v2 and keep character quick-access references private.
-- Append-only migration. Existing v1 documents remain valid until explicitly saved.

begin;

create or replace function app.is_valid_character_data_v2(p_data jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
  v_id jsonb;
  v_kind text;
begin
  if jsonb_typeof(p_data) is distinct from 'object'
    or p_data->'schema_version' is distinct from '2'::jsonb
    or jsonb_typeof(p_data->'skills') is distinct from 'array'
    or jsonb_typeof(p_data->'equipment') is distinct from 'array'
    or jsonb_typeof(p_data->'combat') is distinct from 'object'
    or jsonb_typeof(p_data#>'{combat,quick_access}') is distinct from 'object'
    or jsonb_typeof(p_data#>'{combat,quick_access,skills}') is distinct from 'array'
    or jsonb_typeof(p_data#>'{combat,quick_access,weapons}') is distinct from 'array' then
    return false;
  end if;

  for v_item in select value from jsonb_array_elements(p_data->'equipment') loop
    v_kind := v_item->>'kind';
    if jsonb_typeof(v_item) is distinct from 'object'
      or jsonb_typeof(v_item->'id') is distinct from 'string'
      or v_item->>'id' = ''
      or v_kind is null
      or v_kind not in ('item', 'weapon', 'armor', 'tool', 'consumable') then
      return false;
    end if;
  end loop;

  if (select count(*) from jsonb_array_elements(p_data->'skills') as skill)
       <> (select count(distinct skill->>'id') from jsonb_array_elements(p_data->'skills') as skill)
    or (select count(*) from jsonb_array_elements(p_data->'equipment') as item)
       <> (select count(distinct item->>'id') from jsonb_array_elements(p_data->'equipment') as item)
    or (select count(*) from jsonb_array_elements_text(p_data#>'{combat,quick_access,skills}') as ref)
       <> (select count(distinct ref) from jsonb_array_elements_text(p_data#>'{combat,quick_access,skills}') as ref)
    or (select count(*) from jsonb_array_elements_text(p_data#>'{combat,quick_access,weapons}') as ref)
       <> (select count(distinct ref) from jsonb_array_elements_text(p_data#>'{combat,quick_access,weapons}') as ref) then
    return false;
  end if;

  for v_id in select value from jsonb_array_elements(p_data#>'{combat,quick_access,skills}') loop
    if jsonb_typeof(v_id) is distinct from 'string'
      or not exists (
        select 1 from jsonb_array_elements(p_data->'skills') as skill
        where skill->>'id' = v_id #>> '{}'
      ) then
      return false;
    end if;
  end loop;

  for v_id in select value from jsonb_array_elements(p_data#>'{combat,quick_access,weapons}') loop
    if jsonb_typeof(v_id) is distinct from 'string'
      or not exists (
        select 1 from jsonb_array_elements(p_data->'equipment') as item
        where item->>'id' = v_id #>> '{}'
          and item->>'kind' = 'weapon'
      ) then
      return false;
    end if;
  end loop;

  return true;
end;
$$;

revoke all on function app.is_valid_character_data_v2(jsonb) from public, anon, authenticated, service_role;
grant execute on function app.is_valid_character_data_v2(jsonb) to authenticated, service_role;

alter table public.characters drop constraint characters_data_schema_v1;
alter table public.characters
  add constraint characters_data_schema_v1_v2 check (
    jsonb_typeof(data->'background') is not distinct from 'object'
    and jsonb_typeof(data#>'{background,concept}') is not distinct from 'string'
    and jsonb_typeof(data#>'{background,age}') is not distinct from 'string'
    and jsonb_typeof(data#>'{background,appearance}') is not distinct from 'string'
    and jsonb_typeof(data#>'{background,languages}') is not distinct from 'string'
    and jsonb_typeof(data->'attributes') is not distinct from 'object'
    and jsonb_typeof(data#>'{attributes,st}') is not distinct from 'number'
    and jsonb_typeof(data#>'{attributes,dx}') is not distinct from 'number'
    and jsonb_typeof(data#>'{attributes,iq}') is not distinct from 'number'
    and jsonb_typeof(data#>'{attributes,ht}') is not distinct from 'number'
    and jsonb_typeof(data->'skills') is not distinct from 'array'
    and jsonb_typeof(data->'advantages') is not distinct from 'array'
    and jsonb_typeof(data->'disadvantages') is not distinct from 'array'
    and jsonb_typeof(data->'equipment') is not distinct from 'array'
    and jsonb_typeof(data->'notes') is not distinct from 'string'
    and (
      data->'schema_version' = '1'::jsonb
      or (data->'schema_version' = '2'::jsonb and app.is_valid_character_data_v2(data))
    )
  );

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
  select c.* into v_character
    from public.characters c
   where c.id = p_character_id and c.archived_at is null;

  if not found or not app.is_member(v_character.campaign_id) then return null; end if;

  v_can_see_all := v_character.owner_id = auth.uid()
    or app.has_permission(v_character.campaign_id, 'character.manage');
  v_general_visible := v_can_see_all or v_character.visible_sections ->> 'general' = 'true';
  v_data := v_character.data;

  if not v_can_see_all then
    if v_character.visible_sections ->> 'general' = 'false' then v_data := v_data - 'background'; end if;
    if v_character.visible_sections ->> 'attributes' = 'false' then v_data := v_data - 'attributes'; end if;
    if v_character.visible_sections ->> 'skills' = 'false' then
      v_data := v_data - 'skills';
      if jsonb_typeof(v_data#>'{combat,quick_access}') = 'object' then
        v_data := jsonb_set(v_data, '{combat,quick_access}', (v_data#>'{combat,quick_access}') - 'skills');
      end if;
    end if;
    if v_character.visible_sections ->> 'advantages' = 'false' then v_data := v_data - 'advantages'; end if;
    if v_character.visible_sections ->> 'disadvantages' = 'false' then v_data := v_data - 'disadvantages'; end if;
    if v_character.visible_sections ->> 'combat' = 'false' then v_data := v_data - 'combat'; end if;
    if v_character.visible_sections ->> 'equipment' = 'false' then
      v_data := v_data - 'equipment';
      if jsonb_typeof(v_data#>'{combat,quick_access}') = 'object' then
        v_data := jsonb_set(v_data, '{combat,quick_access}', (v_data#>'{combat,quick_access}') - 'weapons');
      end if;
    end if;
    if v_character.visible_sections ->> 'notes' = 'false' then v_data := v_data - 'notes'; end if;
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

revoke all on function public.get_character_sheet(uuid) from public, anon;
grant execute on function public.get_character_sheet(uuid) to authenticated;

commit;
