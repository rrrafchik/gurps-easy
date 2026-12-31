\set ON_ERROR_STOP on
begin;
do $$
declare v_definition text;
begin
 select pg_get_functiondef('public.get_character_sheet(uuid)'::regprocedure) into v_definition;
 if position('visible_sections' in v_definition)=0
  or position('perks' in v_definition)=0
  or position('quirks' in v_definition)=0 then
  raise exception 'GE-027.11 FAIL: character sheet visibility does not cover perks and quirks';
 end if;
 raise notice 'GE-027.11 PASS: character sheet visibility includes perks and quirks';
end $$;
rollback;
