\set ON_ERROR_STOP on
begin;

do $$
declare v_definition text; v_constraint text;
begin
 select pg_get_constraintdef(oid) into v_constraint from pg_constraint
 where conrelid='public.character_point_ledger'::regclass and conname='character_point_ledger_category_check';
 if v_constraint is null or position('perks' in v_constraint)=0 then
  raise exception 'GE-027.11 FAIL: CP ledger category does not allow perks';
 end if;
 select pg_get_functiondef('public.purchase_character_global_perk(uuid,uuid,integer,uuid)'::regprocedure) into v_definition;
 if position('entry_type' in v_definition)=0 or position('perk' in v_definition)=0
  or position('p_selected_cost' in v_definition)=0 or position('character_point_ledger' in v_definition)=0
  or position('idempotency_key' in v_definition)=0 then
  raise exception 'GE-027.11 FAIL: perk purchase RPC is missing required checks';
 end if;
 if position('проверка стартового бюджета CP не реализована' in pg_get_functiondef('public.guard_character_perk_writes()'::regprocedure))=0 then
  raise exception 'GE-027.11 FAIL: unpaid initial perks are not blocked';
 end if;
 if to_regclass('public.character_perk_write_permits') is null then
  raise exception 'GE-027.11 FAIL: protected perk write permit table is missing';
 end if;
 if to_regprocedure('public.guard_character_perk_writes()') is null then
  raise exception 'GE-027.11 FAIL: perk write guard is missing';
 end if;
 raise notice 'GE-027.11 PASS: perk purchase RPC, ledger, idempotency and write guard are installed';
end $$;

rollback;
