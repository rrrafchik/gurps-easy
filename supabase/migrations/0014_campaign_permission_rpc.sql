-- 0014_campaign_permission_rpc.sql
-- GE-017.4: expose the current user's campaign permission check to PostgREST.
-- The caller cannot supply a user id; app.has_permission resolves auth.uid().

begin;

create or replace function public.has_campaign_permission(
  p_campaign_id uuid,
  p_permission text
)
returns boolean
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$
  select app.has_permission(p_campaign_id, p_permission);
$$;

revoke all on function public.has_campaign_permission(uuid, text) from public;
revoke all on function public.has_campaign_permission(uuid, text) from anon;
grant execute on function public.has_campaign_permission(uuid, text) to authenticated;

commit;
