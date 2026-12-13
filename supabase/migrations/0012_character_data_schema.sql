-- 0012_character_data_schema.sql
-- GE-016.3: backfill and enforce the versioned character data envelope.
-- Append-only: do not modify migrations 0010 or 0011.

begin;

update public.characters
set data =
  jsonb_build_object(
    'schema_version', 1,
    'background', jsonb_build_object('concept', '', 'age', '', 'appearance', '', 'languages', ''),
    'attributes', jsonb_build_object('st', 10, 'dx', 10, 'iq', 10, 'ht', 10),
    'skills', '[]'::jsonb,
    'advantages', '[]'::jsonb,
    'disadvantages', '[]'::jsonb,
    'equipment', '[]'::jsonb,
    'notes', ''
  ) || data
  || jsonb_build_object(
    'background', jsonb_build_object('concept', '', 'age', '', 'appearance', '', 'languages', '')
      || case when jsonb_typeof(data->'background') = 'object' then data->'background' else '{}'::jsonb end,
    'attributes', jsonb_build_object('st', 10, 'dx', 10, 'iq', 10, 'ht', 10)
      || case when jsonb_typeof(data->'attributes') = 'object' then data->'attributes' else '{}'::jsonb end
  )
where jsonb_typeof(data->'background') is distinct from 'object'
   or jsonb_typeof(data->'attributes') is distinct from 'object'
   or jsonb_typeof(data->'skills') is distinct from 'array'
   or jsonb_typeof(data->'advantages') is distinct from 'array'
   or jsonb_typeof(data->'disadvantages') is distinct from 'array'
   or jsonb_typeof(data->'equipment') is distinct from 'array'
   or jsonb_typeof(data->'notes') is distinct from 'string'
   or jsonb_typeof(data#>'{background,concept}') is distinct from 'string'
   or jsonb_typeof(data#>'{background,age}') is distinct from 'string'
   or jsonb_typeof(data#>'{background,appearance}') is distinct from 'string'
   or jsonb_typeof(data#>'{background,languages}') is distinct from 'string'
   or jsonb_typeof(data#>'{attributes,st}') is distinct from 'number'
   or jsonb_typeof(data#>'{attributes,dx}') is distinct from 'number'
   or jsonb_typeof(data#>'{attributes,iq}') is distinct from 'number'
   or jsonb_typeof(data#>'{attributes,ht}') is distinct from 'number';

alter table public.characters
  add constraint characters_data_schema_v1 check (
    data->'schema_version' IS NOT DISTINCT FROM '1'::jsonb
    and jsonb_typeof(data->'background') IS NOT DISTINCT FROM 'object'
    and jsonb_typeof(data#>'{background,concept}') IS NOT DISTINCT FROM 'string'
    and jsonb_typeof(data#>'{background,age}') IS NOT DISTINCT FROM 'string'
    and jsonb_typeof(data#>'{background,appearance}') IS NOT DISTINCT FROM 'string'
    and jsonb_typeof(data#>'{background,languages}') IS NOT DISTINCT FROM 'string'
    and jsonb_typeof(data->'attributes') IS NOT DISTINCT FROM 'object'
    and jsonb_typeof(data#>'{attributes,st}') IS NOT DISTINCT FROM 'number'
    and jsonb_typeof(data#>'{attributes,dx}') IS NOT DISTINCT FROM 'number'
    and jsonb_typeof(data#>'{attributes,iq}') IS NOT DISTINCT FROM 'number'
    and jsonb_typeof(data#>'{attributes,ht}') IS NOT DISTINCT FROM 'number'
    and jsonb_typeof(data->'skills') IS NOT DISTINCT FROM 'array'
    and jsonb_typeof(data->'advantages') IS NOT DISTINCT FROM 'array'
    and jsonb_typeof(data->'disadvantages') IS NOT DISTINCT FROM 'array'
    and jsonb_typeof(data->'equipment') IS NOT DISTINCT FROM 'array'
    and jsonb_typeof(data->'notes') IS NOT DISTINCT FROM 'string'
  );

commit;
