-- 0009_privilege_hardening.sql
-- GE-014: remove excessive client table privileges and harden future defaults.
-- Append-only migration. Existing application data and service_role grants are preserved.

begin;

-- Supabase's current default ACL for tables created by postgres in public
-- grants broad table privileges to anon and authenticated. Remove those
-- defaults so future application tables do not inherit client write/admin rights.
alter default privileges for role postgres in schema public
  revoke all privileges on tables from anon, authenticated;

-- Rebuild the client-facing table-level grants for the eight application tables.
-- Column-level grants are managed separately below and remain intentionally narrow.
revoke all privileges on table
  public.profiles,
  public.campaigns,
  public.campaign_members,
  public.permissions,
  public.role_permissions,
  public.campaign_settings,
  public.campaign_invitations,
  public.audit_log
from anon, authenticated;

-- Profiles: readable by authenticated users; users can insert/update only
-- their own permitted profile fields, with row ownership enforced by RLS.
grant select on public.profiles to authenticated;
grant insert (id, display_name, locale, avatar_path)
  on public.profiles to authenticated;
grant update (display_name, locale, avatar_path)
  on public.profiles to authenticated;

-- Campaigns: read access plus narrowly scoped editable descriptive fields.
grant select on public.campaigns to authenticated;
grant update (title, summary, description)
  on public.campaigns to authenticated;

-- Membership and permission dictionaries are read-only to clients.
grant select on public.campaign_members to authenticated;
grant select on public.permissions to authenticated;
grant select on public.role_permissions to authenticated;

-- Settings: only the settings payload is client-updatable.
-- updated_by, version and timestamps remain server-controlled.
grant select on public.campaign_settings to authenticated;
grant update (settings) on public.campaign_settings to authenticated;

-- Invitations: expose only the existing safe metadata column allowlist.
-- token_hash is deliberately excluded.
grant select (
  id,
  campaign_id,
  created_by,
  role,
  expires_at,
  max_uses,
  used_count,
  revoked_at,
  created_at
) on public.campaign_invitations to authenticated;

grant select on public.audit_log to authenticated;

-- service_role grants are intentionally untouched. This migration does not
-- alter grants or default privileges in Supabase-managed schemas.

commit;
