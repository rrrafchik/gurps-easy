-- 0058: keep used Homebrew mechanics immutable even after a character removes the trait.
begin;

create or replace function public.guard_referenced_global_library_mechanics()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
 v_referenced boolean;
begin
 if new.entry_type is not distinct from old.entry_type
  and new.cost_mode is not distinct from old.cost_mode
  and new.base_cost is not distinct from old.base_cost
  and new.max_level is not distinct from old.max_level
  and new.rules_data is not distinct from old.rules_data then
  return new;
 end if;

 select
  exists(
   select 1
   from public.characters c
   cross join lateral (
    select value from jsonb_array_elements(
     case when jsonb_typeof(c.data->'advantages')='array' then c.data->'advantages' else '[]'::jsonb end
    )
    union all
    select value from jsonb_array_elements(
     case when jsonb_typeof(c.data->'disadvantages')='array' then c.data->'disadvantages' else '[]'::jsonb end
    )
    union all
    select value from jsonb_array_elements(
     case when jsonb_typeof(c.data->'perks')='array' then c.data->'perks' else '[]'::jsonb end
    )
   ) used_trait
   where used_trait.value->>'library_entry_id'=old.id::text
  )
  or exists(select 1 from public.character_global_trait_operations o where o.library_entry_id=old.id)
  or exists(select 1 from public.character_global_perk_operations o where o.library_entry_id=old.id)
 into v_referenced;

 if v_referenced then
  raise exception 'Нельзя менять механику Homebrew-записи, которая уже использовалась персонажем. Создайте новую запись.'
   using errcode='22023';
 end if;
 return new;
end $$;

comment on function public.guard_referenced_global_library_mechanics() is
 'Prevents changing mechanical fields while a character currently references an entry or a successful idempotent trait/perk operation has ever used it.';

commit;
