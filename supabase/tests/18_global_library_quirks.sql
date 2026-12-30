\set ON_ERROR_STOP on
begin;

do $$
declare v_constraint text;
begin
 select pg_get_constraintdef(oid) into v_constraint
 from pg_constraint
 where conrelid='public.global_library_entries'::regclass
   and conname='global_library_entries_entry_type_check';
 if v_constraint is null or position('quirk' in v_constraint)=0 then
  raise exception 'GE-027.11 FAIL: global library does not allow quirk entry_type';
 end if;
 raise notice 'GE-027.11 PASS: quirk is a supported global library entry type';
end $$;

rollback;
