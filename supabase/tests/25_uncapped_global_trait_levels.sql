\set ON_ERROR_STOP on
begin;
\i fixtures.sql

do $$
declare v_definition text;
begin
 if (select is_nullable from information_schema.columns
     where table_schema='public' and table_name='global_library_entries' and column_name='max_level') <> 'YES' then
  raise exception 'GE-027.11 FAIL: global library max_level must allow NULL for uncapped traits';
 end if;

 select pg_get_functiondef('public.save_global_library_entry(uuid,text,text,text,text,text,text,integer,integer,jsonb,text[],text,text,text,text,boolean)'::regprocedure)
 into v_definition;
 if position('p_max_level not between' in v_definition)=0 then
  raise exception 'GE-027.11 FAIL: save RPC level validation contract changed unexpectedly';
 end if;
end $$;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;

select tests.assert(
 (public.save_global_library_entry(
  null,'advantage','Uncapped test advantage','','Test','','per_level',2,null,
  '{"kind":"mental","levels":true}','{}','Test source','1','','',false
 )).max_level is null,
 'uncapped per-level advantage can be stored without inventing a maximum'
);

select tests.assert_raises(
 $$select public.save_global_library_entry(
  null,'advantage','Invalid uncapped fixed','','Test','','fixed',5,null,
  '{}','{}','Test source','1','','',false
 )$$,
 '23514',
 'fixed-cost entry cannot have a null maximum level'
);

select tests.assert_raises(
 $$select public.save_global_library_entry(
  null,'advantage','Invalid zero level','','Test','','per_level',2,0,
  '{}','{}','Test source','1','','',false
 )$$,
 '22023',
 'non-null maximum level must remain in the supported positive range'
);

reset role;
rollback;
