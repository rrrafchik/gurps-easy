-- 0056: preserve purchased character mechanics when a referenced Homebrew entry is edited.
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

 select exists(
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
 ) into v_referenced;

 if v_referenced then
  raise exception 'Нельзя менять тип, стоимость, уровни или параметры правил Homebrew-записи, уже использованной персонажем. Создайте новую версию записи.'
   using errcode='22023';
 end if;
 return new;
end $$;

drop trigger if exists global_library_guard_referenced_mechanics on public.global_library_entries;
create trigger global_library_guard_referenced_mechanics
before update of entry_type,cost_mode,base_cost,max_level,rules_data
on public.global_library_entries
for each row execute function public.guard_referenced_global_library_mechanics();

revoke all on function public.guard_referenced_global_library_mechanics() from public,anon,authenticated;
grant execute on function public.guard_referenced_global_library_mechanics() to service_role;

comment on function public.guard_referenced_global_library_mechanics() is
 'Prevents changing mechanical fields of a global library entry once any character stores a reference to it. Create a new entry for a changed mechanic.';

commit;
