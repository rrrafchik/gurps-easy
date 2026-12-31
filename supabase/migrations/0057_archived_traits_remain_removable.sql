-- 0057: archived global traits remain removable from characters, but cannot be newly acquired.
begin;

do $$
declare
 v_definition text;
 v_updated text;
begin
 v_definition:=pg_get_functiondef('public.adjust_character_global_trait(uuid,uuid,integer,uuid)'::regprocedure);
 v_updated:=replace(v_definition,
  'where id=p_library_entry_id and archived_at is null for share',
  'where id=p_library_entry_id for share');
 if v_updated=v_definition then
  raise exception 'GE-027.11 migration 0057: expected library lookup clause was not found';
 end if;
 v_definition:=v_updated;
 v_updated:=replace(v_definition,
  E'if p_direction=1 then\n  if v_entry.cost_mode',
  E'if p_direction=1 then\n  if v_entry.archived_at is not null then raise exception ''Архивную черту нельзя приобретать или повышать'' using errcode=''22023''; end if;\n  if v_entry.cost_mode');
 if v_updated=v_definition then
  raise exception 'GE-027.11 migration 0057: expected acquisition branch was not found';
 end if;
 execute v_updated;
end $$;

commit;
