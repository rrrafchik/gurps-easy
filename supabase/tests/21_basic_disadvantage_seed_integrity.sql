\set ON_ERROR_STOP on
begin;

do $$
declare
 v_total integer;
 v_active integer;
 v_valid integer;
begin
 select count(*),count(*) filter(where archived_at is null)
 into v_total,v_active
 from public.global_library_entries
 where entry_type='disadvantage'
   and lower(btrim(name_original)) in ('berserk','bully','charitable','chronic depression');

 if v_total<>4 or v_active<>4 then
  raise exception 'GE-027.11 FAIL: expected exactly four active canonical rows and no archived duplicates; total %, active %',v_total,v_active;
 end if;

 select count(*) into v_valid
 from (
  values
   ('Berserk','124',-10),
   ('Bully','125',-10),
   ('Charitable','125',-15),
   ('Chronic Depression','126',-15)
 ) expected(name_original,source_page,cp_value)
 join public.global_library_entries e
  on e.entry_type='disadvantage'
 and lower(btrim(e.name_original))=lower(expected.name_original)
 and e.archived_at is null
 and e.is_homebrew=false
 and e.source='GURPS Basic Set: Characters, Fourth Edition'
 and e.source_page=expected.source_page
 and e.cost_mode='fixed'
 and e.base_cost=expected.cp_value
 and e.max_level=1
 and e.rules_data->>'cp_value'=expected.cp_value::text
 and e.rules_data->>'source_status'='verified_text'
 and e.rules_data->>'self_control'='true';

 if v_valid<>4 then
  raise exception 'GE-027.11 FAIL: one or more inserted disadvantages do not match expected source/cost/mechanics; valid %',v_valid;
 end if;

 raise notice 'GE-027.11 PASS: four Basic Set disadvantages exist exactly once, active, non-Homebrew and source/mechanics verified';
end $$;

rollback;
