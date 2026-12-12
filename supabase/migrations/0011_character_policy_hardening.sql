-- 0011_character_policy_hardening.sql
-- GE-016.2: tighten character update membership and trigger function exposure.
-- Append-only follow-up; migration 0010 remains immutable.

begin;

-- A SECURITY INVOKER trigger function is not an RPC endpoint. Keep it
-- unavailable to client roles and pin its search_path like other functions.
alter function public.bump_character_version() set search_path = '';
revoke execute on function public.bump_character_version()
  from public, anon, authenticated;

-- Character owners may edit their own sheet only while they remain active
-- members of the campaign. Campaign managers retain their explicit permission.
drop policy characters_update on public.characters;
create policy characters_update on public.characters
  for update to authenticated
  using (
    (owner_id = auth.uid() and app.is_member(campaign_id))
    or app.has_permission(campaign_id, 'character.manage')
  )
  with check (
    (owner_id = auth.uid() and app.is_member(campaign_id))
    or app.has_permission(campaign_id, 'character.manage')
  );

commit;
