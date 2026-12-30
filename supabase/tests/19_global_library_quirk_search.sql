\set ON_ERROR_STOP on
begin read only;

do $$
declare v_definition text;
begin
 select pg_get_functiondef('public.list_global_library_entries(text,text,boolean)'::regprocedure)
 into v_definition;
 if position('quirk' in v_definition)=0 then
  raise exception 'GE-027.11 FAIL: list_global_library_entries does not accept quirk';
 end if;
 raise notice 'GE-027.11 PASS: quirk is accepted by library listing RPC';
end $$;

rollback;
