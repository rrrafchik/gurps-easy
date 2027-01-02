\set ON_ERROR_STOP on
begin;

do $$
declare v_constraint text; v_definition text;
begin
 select pg_get_constraintdef(oid) into v_constraint
 from pg_constraint
 where conrelid='public.global_library_entries'::regclass
  and conname='global_library_entries_entry_type_check';
 if v_constraint is null or position('perk' in v_constraint)=0 then
  raise exception 'GE-027.11 FAIL: global library does not allow perk entry_type';
 end if;

 select pg_get_functiondef('public.list_global_library_entries(text,text,boolean)'::regprocedure)
 into v_definition;
 if position('perk' in v_definition)=0 then
  raise exception 'GE-027.11 FAIL: listing RPC does not accept perk';
 end if;

 select pg_get_functiondef('public.save_global_library_entry(uuid,text,text,text,text,text,text,integer,integer,jsonb,text[],text,text,text,text,boolean)'::regprocedure)
 into v_definition;
 if position('perk' in v_definition)=0 or position('modifiable' in v_definition)=0
  or position('cost' in v_definition)=0 then
  raise exception 'GE-027.11 FAIL: saving RPC lacks perk validation';
 end if;
 raise notice 'GE-027.11 PASS: perk type, listing and server-side cost validation are installed';
end $$;

rollback;
