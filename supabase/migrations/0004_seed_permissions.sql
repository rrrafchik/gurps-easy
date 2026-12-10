-- 0004_seed_permissions.sql
-- Справочник разрешений и матрица ролей.

insert into public.permissions (code, description) values
  ('campaign.view', 'Просмотр кампании'),
  ('campaign.edit', 'Редактирование кампании'),
  ('campaign.archive', 'Архивирование кампании'),
  ('campaign.settings.edit', 'Изменение настроек кампании'),
  ('campaign.members.view', 'Просмотр участников'),
  ('campaign.members.manage', 'Управление участниками'),
  ('campaign.roles.manage', 'Управление ролями и владением'),
  ('invitation.create', 'Создание приглашений'),
  ('invitation.revoke', 'Отзыв приглашений'),
  ('invitation.view', 'Просмотр приглашений'),
  ('audit.view', 'Просмотр журнала действий')
on conflict (code) do update
  set description = excluded.description;

insert into public.role_permissions (role, permission_code) values
  ('owner', 'campaign.view'),
  ('owner', 'campaign.edit'),
  ('owner', 'campaign.archive'),
  ('owner', 'campaign.settings.edit'),
  ('owner', 'campaign.members.view'),
  ('owner', 'campaign.members.manage'),
  ('owner', 'campaign.roles.manage'),
  ('owner', 'invitation.create'),
  ('owner', 'invitation.revoke'),
  ('owner', 'invitation.view'),
  ('owner', 'audit.view'),

  ('gm', 'campaign.view'),
  ('gm', 'campaign.edit'),
  ('gm', 'campaign.settings.edit'),
  ('gm', 'campaign.members.view'),
  ('gm', 'campaign.members.manage'),
  ('gm', 'invitation.create'),
  ('gm', 'invitation.revoke'),
  ('gm', 'invitation.view'),
  ('gm', 'audit.view'),

  ('player', 'campaign.view'),
  ('player', 'campaign.members.view')
on conflict (role, permission_code) do nothing;
