-- GE-025: validate structured equipment metadata at the database boundary.
-- Existing schema-v2 records remain valid; new optional fields are constrained only when present.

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
  v_detail record;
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

    if v_item ? 'equipped' and jsonb_typeof(v_item->'equipped') is distinct from 'boolean' then
      return false;
    end if;

    if v_item ? 'weapon' then
      if v_kind <> 'weapon' or jsonb_typeof(v_item->'weapon') is distinct from 'object' then
        return false;
      end if;
      for v_detail in select key, value from jsonb_each(v_item->'weapon') loop
        if v_detail.key not in ('damage','reach','parry','accuracy','range','rateOfFire','shots','bulk','requiredST')
          or jsonb_typeof(v_detail.value) is distinct from 'string'
          or length(v_detail.value #>> '{}') > 100 then
          return false;
        end if;
      end loop;
    end if;

    if v_item ? 'armor' then
      if v_kind <> 'armor' or jsonb_typeof(v_item->'armor') is distinct from 'object' then
        return false;
      end if;
      for v_detail in select key, value from jsonb_each(v_item->'armor') loop
        if v_detail.key not in ('dr','locations','notes')
          or jsonb_typeof(v_detail.value) is distinct from 'string'
          or length(v_detail.value #>> '{}') > 500 then
          return false;
        end if;
      end loop;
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

commit;
