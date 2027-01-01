-- 0059: correct global disadvantage buy-off CP sign and stored point value.
-- Append-only correction for databases that received the signed-cost variant
-- recorded in the historical 0043 migration. Fresh installs already have the
-- corrected expressions from the checked-in 0043 and must remain compatible.
begin;

do $$
declare
 v_definition text;
 v_updated text;
begin
 v_definition:=pg_get_functiondef('public.adjust_character_global_trait(uuid,uuid,integer,uuid)'::regprocedure);

 -- A disadvantage has a negative library cost, but buying it off costs the
 -- absolute value. The ledger delta must therefore be negative.
 v_updated:=replace(
  v_definition,
  E'if v_type=''disadvantage'' then\n   v_cost:=v_entry.base_cost;\n   v_delta:=-v_cost;',
  E'if v_type=''disadvantage'' then\n   v_cost:=abs(v_entry.base_cost);\n   v_delta:=-v_cost;'
 );
 if v_updated=v_definition
  and position('v_cost:=abs(v_entry.base_cost);' in v_definition)=0 then
  raise exception 'GE-027 correction 0059: unrecognized disadvantage buy-off cost expression';
 end if;
 v_definition:=v_updated;

 -- Character sheet points retain the negative library cost for disadvantages.
 v_updated:=replace(
  v_definition,
  '(case when v_type=''advantage'' then 1 else -1 end)*v_entry.base_cost*v_new_level',
  'v_entry.base_cost*v_new_level'
 );
 if v_updated=v_definition
  and position('v_entry.base_cost*v_new_level' in v_definition)=0 then
  raise exception 'GE-027 correction 0059: unrecognized trait points expression';
 end if;

 execute v_updated;
end $$;

commit;
