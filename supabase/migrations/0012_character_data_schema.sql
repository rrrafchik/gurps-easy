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
    'schema_version', 1,
    'background', jsonb_build_object('concept', '', 'age', '', 'appearance', '', 'languages', '')
      || case when jsonb_typeof(data->'background') = 'object' then data->'background' else '{}'::jsonb end,
    'attributes', jsonb_build_object('st', 10, 'dx', 10, 'iq', 10, 'ht', 10)
      || case when jsonb_typeof(data->'attributes') = 'object' then data->'attributes' else '{}'::jsonb end
  )
where data->'schema_version' is distinct from '1'::jsonb
   or jsonb_typeof(data->'background') is distinct from 'object'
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
    data->'schema_version' = '1'::jsonb
    and jsonb_typeof(data->'background') = 'object'
    and jsonb_typeof(data#>'{background,concept}') = 'string'
    and jsonb_typeof(data#>'{background,age}') = 'string'
    and jsonb_typeof(data#>'{background,appearance}') = 'string'
    and jsonb_typeof(data#>'{background,languages}') = 'string'
    and jsonb_typeof(data->'attributes') = 'object'
    and jsonb_typeof(data#>'{attributes,st}') = 'number'
    and jsonb_typeof(data#>'{attributes,dx}') = 'number'
    and jsonb_typeof(data#>'{attributes,iq}') = 'number'
    and jsonb_typeof(data#>'{attributes,ht}') = 'number'
    and jsonb_typeof(data->'skills') = 'array'
    and jsonb_typeof(data->'advantages') = 'array'
    and jsonb_typeof(data->'disadvantages') = 'array'
    and jsonb_typeof(data->'equipment') = 'array'
    and jsonb_typeof(data->'notes') = 'string'
  );

commit;
