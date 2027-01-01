\set ON_ERROR_STOP on

-- Simulate the older live function body that used signed disadvantage cost
-- and inverted the stored point sign. Then execute migration 0059 and verify
-- that the drift is repaired. This runs only in the disposable CI database.
do $$
declare
 v_definition text;
 v_updated text;
begin
 v_definition:=pg_get_functiondef('public.adjust_character_global_trait(uuid,uuid,integer,uuid)'::regprocedure);
 v_updated:=replace(
  v_definition,
  'v_cost:=abs(v_entry.base_cost);',
  'v_cost:=v_entry.base_cost;'
 );
 if v_updated=v_definition then
  raise exception 'test setup failed: corrected buy-off expression not found';
 end if;
 v_definition:=v_updated;
 v_updated:=replace(
  v_definition,
  'v_entry.base_cost*v_new_level',
  '(case when v_type=''advantage'' then 1 else -1 end)*v_entry.base_cost*v_new_level'
 );
 if v_updated=v_definition then
  raise exception 'test setup failed: corrected trait points expression not found';
 end if;
 execute v_updated;
end $$;

\i ../migrations/0059_correct_global_disadvantage_buyoff_cost.sql

do $$
declare
 v_definition text;
begin
 v_definition:=pg_get_functiondef('public.adjust_character_global_trait(uuid,uuid,integer,uuid)'::regprocedure);
 if position('v_cost:=abs(v_entry.base_cost);' in v_definition)=0 then
  raise exception 'migration 0059 did not restore absolute disadvantage buy-off cost';
 end if;
 if position('(case when v_type=''advantage'' then 1 else -1 end)*v_entry.base_cost*v_new_level' in v_definition)>0 then
  raise exception 'migration 0059 left inverted disadvantage points expression';
 end if;
 if position('v_entry.base_cost*v_new_level' in v_definition)=0 then
  raise exception 'migration 0059 did not restore signed library points';
 end if;
end $$;

-- Idempotency: running 0059 again against an already-correct function is safe.
\i ../migrations/0059_correct_global_disadvantage_buyoff_cost.sql
