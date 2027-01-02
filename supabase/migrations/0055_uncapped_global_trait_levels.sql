-- 0055: preserve uncapped GURPS advantage levels in the global library.
begin;

-- GURPS traits may have no rules-defined maximum level. NULL means "no cap";
-- it must not be silently converted to an arbitrary numeric maximum.
alter table public.global_library_entries
  alter column max_level drop not null;

alter table public.global_library_entries
  drop constraint if exists global_library_entries_max_level_check;
alter table public.global_library_entries
  add constraint global_library_entries_max_level_check
  check (max_level is null or max_level between 1 and 1000);

alter table public.global_library_entries
  drop constraint if exists global_library_entries_uncapped_cost_mode_check;
alter table public.global_library_entries
  add constraint global_library_entries_uncapped_cost_mode_check
  check (max_level is not null or cost_mode in ('per_level','variable'));

alter table public.global_library_entries
  drop constraint if exists global_library_entries_fixed_level_check;
alter table public.global_library_entries
  add constraint global_library_entries_fixed_level_check
  check (cost_mode <> 'fixed' or max_level is not distinct from 1);

comment on column public.global_library_entries.max_level is
  'Maximum purchasable level; NULL means the GURPS source defines no upper limit.';

commit;
