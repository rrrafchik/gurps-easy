-- 0047: allow GURPS quirks as first-class global library entries.
begin;

alter table public.global_library_entries
  drop constraint if exists global_library_entries_entry_type_check;

alter table public.global_library_entries
  add constraint global_library_entries_entry_type_check
  check (entry_type in ('skill','advantage','disadvantage','quirk','technique','spell','equipment','template','other'));

commit;
