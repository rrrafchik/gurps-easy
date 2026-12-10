-- 0003_rls.sql
-- Row Level Security и права ролей Supabase.

alter table public.profiles enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_members enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.campaign_settings enable row level security;
alter table public.campaign_invitations enable row level security;
alter table public.audit_log enable row level security;

-- 1. Профили

create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.shares_campaign_with(id));

create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- 2. Кампании

create policy campaigns_select on public.campaigns
  for select to authenticated
  using (public.is_campaign_member(id, auth.uid()));

create policy campaigns_update on public.campaigns
  for update to authenticated
  using (public.has_campaign_permission(id, auth.uid(), 'campaign.edit'))
  with check (public.has_campaign_permission(id, auth.uid(), 'campaign.edit'));

-- 3. Участники

create policy campaign_members_select on public.campaign_members
  for select to authenticated
  using (public.is_campaign_member(campaign_id, auth.uid()));

-- 4. Справочник разрешений

create policy permissions_select on public.permissions
  for select to authenticated
  using (true);

create policy role_permissions_select on public.role_permissions
  for select to authenticated
  using (true);

-- 5. Настройки кампании

create policy campaign_settings_select on public.campaign_settings
  for select to authenticated
  using (public.has_campaign_permission(campaign_id, auth.uid(), 'campaign.view'));

create policy campaign_settings_update on public.campaign_settings
  for update to authenticated
  using (public.has_campaign_permission(campaign_id, auth.uid(), 'campaign.settings.edit'))
  with check (public.has_campaign_permission(campaign_id, auth.uid(), 'campaign.settings.edit'));

-- 6. Приглашения

create policy campaign_invitations_select on public.campaign_invitations
  for select to authenticated
  using (public.has_campaign_permission(campaign_id, auth.uid(), 'invitation.view'));

-- 7. Журнал

create policy audit_log_select on public.audit_log
  for select to authenticated
  using (public.has_campaign_permission(campaign_id, auth.uid(), 'audit.view'));

-- 8. Гранты

grant select, insert on public.profiles to authenticated;
grant update (display_name, locale, avatar_path) on public.profiles to authenticated;

grant select on public.campaigns to authenticated;
grant update (title, summary, description) on public.campaigns to authenticated;

grant select on public.campaign_members to authenticated;

grant select on public.permissions to authenticated;
grant select on public.role_permissions to authenticated;

grant select on public.campaign_settings to authenticated;
grant update (settings, updated_by) on public.campaign_settings to authenticated;

grant select (id, campaign_id, created_by, role, expires_at, max_uses, used_count, revoked_at, created_at)
  on public.campaign_invitations to authenticated;

grant select on public.audit_log to authenticated;

-- Функции по умолчанию доступны PUBLIC, поэтому явно ограничиваем круг ролей.
revoke execute on all functions in schema public from public;
grant execute on all functions in schema public to authenticated;

-- service_role используется только серверными задачами и обходит RLS
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- anon не получает доступа к данным приложения
revoke all on public.profiles from anon;
revoke all on public.campaigns from anon;
revoke all on public.campaign_members from anon;
revoke all on public.campaign_settings from anon;
revoke all on public.campaign_invitations from anon;
revoke all on public.audit_log from anon;
revoke all on public.permissions from anon;
revoke all on public.role_permissions from anon;
