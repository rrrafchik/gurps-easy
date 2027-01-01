-- 0059: correct disadvantage buy-off CP sign and stored point value.
-- Append-only correction for the signed-cost variant recorded in the live 0043 history.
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
 if v_updated=v_definition then
  raise exception 'GE-027 correction 0059: expected signed disadvantage buy-off block was not found';
 end if;
 v_definition:=v_updated;

 -- Character sheet points retain the negative library cost for disadvantages.
 v_updated:=replace(
  v_definition,
  '(case when v_type=''advantage'' then 1 else -1 end)*v_entry.base_cost*v_new_level',
  'v_entry.base_cost*v_new_level'
 );
 if v_updated=v_definition then
  raise exception 'GE-027 correction 0059: expected inverted trait points expression was not found';
 end if;

 execute v_updated;
end $$;

commit;
