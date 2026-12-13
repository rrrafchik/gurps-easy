-- 0013_character_structured_entries.sql
-- GE-016.4: convert legacy list strings to structured records and enforce entry shape.
-- Append-only: preserve all existing entry text and unknown object properties.

begin;

update public.characters c
set data = c.data || jsonb_build_object(
  'skills', (
    select coalesce(jsonb_agg(
      case
        when jsonb_typeof(item) = 'string' then jsonb_build_object(
          'id', 'legacy-skills-' || ordinality::text,
          'name', btrim(item #>> '{}'),
          'notes', ''
        )
        when jsonb_typeof(item) = 'object' then
          item || jsonb_build_object(
            'id', coalesce(nullif(item->>'id', ''), 'legacy-skills-' || ordinality::text),
            'name', coalesce(item->>'name', item->>'title', item->>'label', ''),
            'notes', coalesce(item->>'notes', '')
          )
        else jsonb_build_object(
          'id', 'legacy-skills-' || ordinality::text,
          'name', item::text,
          'notes', ''
        )
      end order by ordinality
    ), '[]'::jsonb)
    from jsonb_array_elements(c.data->'skills') with ordinality as e(item, ordinality)
  ),
  'advantages', (
    select coalesce(jsonb_agg(
      case
        when jsonb_typeof(item) = 'string' then jsonb_build_object(
          'id', 'legacy-advantages-' || ordinality::text,
          'name', btrim(item #>> '{}'),
          'notes', ''
        )
        when jsonb_typeof(item) = 'object' then
          item || jsonb_build_object(
            'id', coalesce(nullif(item->>'id', ''), 'legacy-advantages-' || ordinality::text),
            'name', coalesce(item->>'name', item->>'title', item->>'label', ''),
            'notes', coalesce(item->>'notes', '')
          )
        else jsonb_build_object(
          'id', 'legacy-advantages-' || ordinality::text,
          'name', item::text,
          'notes', ''
        )
      end order by ordinality
    ), '[]'::jsonb)
    from jsonb_array_elements(c.data->'advantages') with ordinality as e(item, ordinality)
  ),
  'disadvantages', (
    select coalesce(jsonb_agg(
      case
        when jsonb_typeof(item) = 'string' then jsonb_build_object(
          'id', 'legacy-disadvantages-' || ordinality::text,
          'name', btrim(item #>> '{}'),
          'notes', ''
        )
        when jsonb_typeof(item) = 'object' then
          item || jsonb_build_object(
            'id', coalesce(nullif(item->>'id', ''), 'legacy-disadvantages-' || ordinality::text),
            'name', coalesce(item->>'name', item->>'title', item->>'label', ''),
            'notes', coalesce(item->>'notes', '')
          )
        else jsonb_build_object(
          'id', 'legacy-disadvantages-' || ordinality::text,
          'name', item::text,
          'notes', ''
        )
      end order by ordinality
    ), '[]'::jsonb)
    from jsonb_array_elements(c.data->'disadvantages') with ordinality as e(item, ordinality)
  ),
  'equipment', (
    select coalesce(jsonb_agg(
      case
        when jsonb_typeof(item) = 'string' then jsonb_build_object(
          'id', 'legacy-equipment-' || ordinality::text,
          'name', btrim(item #>> '{}'),
          'notes', ''
        )
        when jsonb_typeof(item) = 'object' then
          item || jsonb_build_object(
            'id', coalesce(nullif(item->>'id', ''), 'legacy-equipment-' || ordinality::text),
            'name', coalesce(item->>'name', item->>'title', item->>'label', ''),
            'notes', coalesce(item->>'notes', '')
          )
        else jsonb_build_object(
          'id', 'legacy-equipment-' || ordinality::text,
          'name', item::text,
          'notes', ''
        )
      end order by ordinality
    ), '[]'::jsonb)
    from jsonb_array_elements(c.data->'equipment') with ordinality as e(item, ordinality)
  )
)
where jsonb_typeof(c.data->'skills') = 'array'
   or jsonb_typeof(c.data->'advantages') = 'array'
   or jsonb_typeof(c.data->'disadvantages') = 'array'
   or jsonb_typeof(c.data->'equipment') = 'array';

alter table public.characters
  add constraint characters_data_entries_v1 check (
    not jsonb_path_exists(data->'skills',
      '$[*] ? (@.type() != "object" || @.id.type() != "string" || @.id == "" || @.id.size() > 100 || @.name.type() != "string" || @.name == "" || @.name.size() > 200 || @.notes.type() != "string" || @.notes.size() > 2000)')
    and not jsonb_path_exists(data->'advantages',
      '$[*] ? (@.type() != "object" || @.id.type() != "string" || @.id == "" || @.id.size() > 100 || @.name.type() != "string" || @.name == "" || @.name.size() > 200 || @.notes.type() != "string" || @.notes.size() > 2000)')
    and not jsonb_path_exists(data->'disadvantages',
      '$[*] ? (@.type() != "object" || @.id.type() != "string" || @.id == "" || @.id.size() > 100 || @.name.type() != "string" || @.name == "" || @.name.size() > 200 || @.notes.type() != "string" || @.notes.size() > 2000)')
    and not jsonb_path_exists(data->'equipment',
      '$[*] ? (@.type() != "object" || @.id.type() != "string" || @.id == "" || @.id.size() > 100 || @.name.type() != "string" || @.name == "" || @.name.size() > 200 || @.notes.type() != "string" || @.notes.size() > 2000)')
  );

commit;
