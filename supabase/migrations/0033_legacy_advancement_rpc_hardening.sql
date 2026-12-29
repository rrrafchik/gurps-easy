-- 0033: revoke obsolete generic advancement RPCs from client sessions.
-- The current application uses the server-priced secondary advancement workflow
-- introduced by GE-027.3. The older generic request API accepts a client-supplied
-- CP cost and does not apply a structured character improvement, so it must not
-- remain callable by authenticated clients.

begin;

revoke all on function public.list_character_advancement_requests(uuid)
  from public, anon, authenticated;
revoke all on function public.request_character_advancement(uuid, text, integer, text)
  from public, anon, authenticated;
revoke all on function public.review_character_advancement(uuid, boolean)
  from public, anon, authenticated;

-- Preserve trusted backend access explicitly.
grant execute on function public.list_character_advancement_requests(uuid) to service_role;
grant execute on function public.request_character_advancement(uuid, text, integer, text) to service_role;
grant execute on function public.review_character_advancement(uuid, boolean) to service_role;

commit;
