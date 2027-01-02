-- 0048: make quirks discoverable through the public library RPC.
begin;

create or replace function public.list_global_library_entries(
 p_entry_type text default null,p_search text default null,p_include_archived boolean default false
) returns setof public.global_library_entries
language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null then
  raise exception 'Для просмотра библиотеки необходимо войти' using errcode='42501';
 end if;
 if p_entry_type is not null and p_entry_type not in
  ('skill','advantage','disadvantage','quirk','technique','spell','equipment','template','other') then
  raise exception 'Неизвестный тип элемента библиотеки' using errcode='22023';
 end if;
 return query
 select e.* from public.global_library_entries e
 where (p_entry_type is null or e.entry_type=p_entry_type)
  and (p_include_archived or e.archived_at is null)
  and (nullif(btrim(p_search),'') is null
   or e.name ilike '%'||btrim(p_search)||'%'
   or e.name_original ilike '%'||btrim(p_search)||'%'
   or e.summary ilike '%'||btrim(p_search)||'%'
   or exists(select 1 from unnest(e.tags) tag where tag ilike '%'||btrim(p_search)||'%'))
 order by e.entry_type,lower(e.name),e.id
 limit 500;
end $$;

commit;
