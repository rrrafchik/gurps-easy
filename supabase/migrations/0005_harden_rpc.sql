-- 0005_harden_rpc.sql
-- Исправления независимого аудита GE-004 (R1).
--
-- 1. Внутренние проверки доступа вынесены в схему app, которая не входит
--    в список схем, публикуемых PostgREST (см. supabase/config.toml).
-- 2. Публичные функции-обёртки проверок удалены: клиент не может опрашивать
--    членство и разрешения произвольных пользователей.
-- 3. Приглашение с ролью gm может создать только владелец.
-- 4. Погашение приглашения и работа с участниками используют блокировки строк.

begin;

-- 1. Внутренняя схема и канонические проверки доступа

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

create or replace function app.is_campaign_member(p_campaign_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.campaign_members m
     where m.campaign_id = p_campaign_id
       and m.user_id = p_user_id
       and m.removed_at is null
  );
$$;

create or replace function app.has_campaign_permission(
  p_campaign_id uuid,
  p_user_id uuid,
  p_permission text
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.campaign_members m
      join public.role_permissions rp on rp.role = m.role
     where m.campaign_id = p_campaign_id
       and m.user_id = p_user_id
       and m.removed_at is null
       and rp.permission_code = p_permission
  );
$$;

create or replace function app.shares_campaign_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.campaign_members me
      join public.campaign_members other on other.campaign_id = me.campaign_id
     where me.user_id = auth.uid()
       and me.removed_at is null
       and other.user_id = p_user_id
       and other.removed_at is null
  );
$$;

-- Обёртки для политик RLS: не принимают чужой user_id.
create or replace function app.is_member(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select app.is_campaign_member(p_campaign_id, auth.uid());
$$;

create or replace function app.has_permission(p_campaign_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select app.has_campaign_permission(p_campaign_id, auth.uid(), p_permission);
$$;

-- Внутренние сигнатуры не выдаются клиентским ролям.
revoke execute on all functions in schema app from public, anon;
revoke execute on function app.is_campaign_member(uuid, uuid) from authenticated;
revoke execute on function app.has_campaign_permission(uuid, uuid, text) from authenticated;

grant execute on function app.is_member(uuid) to authenticated;
grant execute on function app.has_permission(uuid, text) to authenticated;
grant execute on function app.shares_campaign_with(uuid) to authenticated;
grant execute on all functions in schema app to service_role;

-- 2. Политики RLS переходят на внутренние обёртки

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or app.shares_campaign_with(id));

drop policy campaigns_select on public.campaigns;
create policy campaigns_select on public.campaigns
  for select to authenticated
  using (app.is_member(id));

drop policy campaigns_update on public.campaigns;
create policy campaigns_update on public.campaigns
  for update to authenticated
  using (app.has_permission(id, 'campaign.edit'))
  with check (app.has_permission(id, 'campaign.edit'));

drop policy campaign_members_select on public.campaign_members;
create policy campaign_members_select on public.campaign_members
  for select to authenticated
  using (app.is_member(campaign_id));

drop policy campaign_settings_select on public.campaign_settings;
create policy campaign_settings_select on public.campaign_settings
  for select to authenticated
  using (app.has_permission(campaign_id, 'campaign.view'));

drop policy campaign_settings_update on public.campaign_settings;
create policy campaign_settings_update on public.campaign_settings
  for update to authenticated
  using (app.has_permission(campaign_id, 'campaign.settings.edit'))
  with check (app.has_permission(campaign_id, 'campaign.settings.edit'));

drop policy campaign_invitations_select on public.campaign_invitations;
create policy campaign_invitations_select on public.campaign_invitations
  for select to authenticated
  using (app.has_permission(campaign_id, 'invitation.view'));

drop policy audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log
  for select to authenticated
  using (app.has_permission(campaign_id, 'audit.view'));

-- 3. Функции, которые ссылались на публичные проверки

create or replace function public.archive_campaign(p_campaign_id uuid)
returns public.campaigns
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_campaign public.campaigns;
begin
  if not app.has_campaign_permission(p_campaign_id, v_user_id, 'campaign.archive') then
    raise exception 'Недостаточно прав для архивирования.' using errcode = '42501';
  end if;

  update public.campaigns
     set status = 'archived', archived_at = now()
   where id = p_campaign_id and archived_at is null
  returning * into v_campaign;

  if not found then
    raise exception 'Кампания не найдена или уже в архиве.' using errcode = 'P0002';
  end if;

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id)
  values (p_campaign_id, v_user_id, 'campaign.archived', 'campaign', p_campaign_id);

  return v_campaign;
end
$$;

create or replace function public.create_campaign_invitation(
  p_campaign_id uuid,
  p_role public.campaign_role default 'player',
  p_expires_in interval default interval '7 days',
  p_max_uses integer default 1
)
returns table (invitation_id uuid, code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_code text;
  v_id uuid;
  v_expires timestamptz;
begin
  if not app.has_campaign_permission(p_campaign_id, v_user_id, 'invitation.create') then
    raise exception 'Недостаточно прав для создания приглашения.' using errcode = '42501';
  end if;

  if p_role = 'owner' then
    raise exception 'Нельзя пригласить второго владельца.' using errcode = '22023';
  end if;

  -- Роль gm выдаёт только владелец: у gm нет campaign.roles.manage.
  if p_role = 'gm'
     and not app.has_campaign_permission(p_campaign_id, v_user_id, 'campaign.roles.manage') then
    raise exception 'Только владелец может приглашать мастеров.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.campaigns c
     where c.id = p_campaign_id and c.archived_at is null
  ) then
    raise exception 'Кампания недоступна для приглашений.' using errcode = 'P0002';
  end if;

  v_code := public.generate_invitation_code();
  v_expires := now() + coalesce(p_expires_in, interval '7 days');

  insert into public.campaign_invitations
    (campaign_id, created_by, role, token_hash, expires_at, max_uses)
  values
    (p_campaign_id, v_user_id, p_role, public.hash_invitation_code(v_code), v_expires,
     coalesce(p_max_uses, 1))
  returning id into v_id;

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id, details)
  values (p_campaign_id, v_user_id, 'invitation.created', 'campaign_invitation', v_id,
          jsonb_build_object('role', p_role, 'max_uses', p_max_uses));

  return query select v_id, v_code, v_expires;
end
$$;

create or replace function public.revoke_campaign_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_campaign_id uuid;
begin
  select campaign_id into v_campaign_id
    from public.campaign_invitations
   where id = p_invitation_id
   for update;

  if v_campaign_id is null then
    raise exception 'Приглашение не найдено.' using errcode = 'P0002';
  end if;

  if not app.has_campaign_permission(v_campaign_id, v_user_id, 'invitation.revoke') then
    raise exception 'Недостаточно прав для отзыва приглашения.' using errcode = '42501';
  end if;

  update public.campaign_invitations
     set revoked_at = now()
   where id = p_invitation_id
     and revoked_at is null;

  if not found then
    return;
  end if;

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id)
  values (v_campaign_id, v_user_id, 'invitation.revoked', 'campaign_invitation', p_invitation_id);
end
$$;

create or replace function public.redeem_campaign_invitation(p_code text)
returns table (campaign_id uuid, role public.campaign_role)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_user_id uuid := auth.uid();
  v_invitation public.campaign_invitations;
  v_status public.campaign_status;
begin
  if v_user_id is null then
    raise exception 'Требуется вход.' using errcode = '28000';
  end if;

  -- Блокировка строки приглашения сериализует погашение и отзыв.
  select * into v_invitation
    from public.campaign_invitations i
   where i.token_hash = public.hash_invitation_code(p_code)
     and i.revoked_at is null
     and i.expires_at > now()
     and i.used_count < i.max_uses
   for update;

  if not found then
    raise exception 'Код не подходит или устарел.' using errcode = 'P0001';
  end if;

  -- Повторная проверка после получения блокировки (на случай ожидания).
  if v_invitation.revoked_at is not null
     or v_invitation.expires_at <= now()
     or v_invitation.used_count >= v_invitation.max_uses then
    raise exception 'Код не подходит или устарел.' using errcode = 'P0001';
  end if;

  -- Блокировка кампании согласует погашение с архивированием.
  select c.status into v_status
    from public.campaigns c
   where c.id = v_invitation.campaign_id
   for share;

  if v_status = 'archived' then
    raise exception 'Кампания в архиве.' using errcode = 'P0002';
  end if;

  if v_invitation.created_by = v_user_id then
    raise exception 'Нельзя погасить собственное приглашение.' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.campaign_members m
     where m.campaign_id = v_invitation.campaign_id
       and m.user_id = v_user_id
       and m.removed_at is null
  ) then
    raise exception 'Вы уже участник этой кампании.' using errcode = 'P0003';
  end if;

  update public.campaign_invitations i
     set used_count = i.used_count + 1
   where i.id = v_invitation.id
     and i.used_count < i.max_uses;

  if not found then
    raise exception 'Код не подходит или устарел.' using errcode = 'P0001';
  end if;

  insert into public.campaign_members (campaign_id, user_id, role, invited_by)
  values (v_invitation.campaign_id, v_user_id, v_invitation.role, v_invitation.created_by)
  on conflict (campaign_id, user_id) do update
     set role = excluded.role,
         removed_at = null,
         joined_at = now(),
         invited_by = excluded.invited_by;

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id, details)
  values (v_invitation.campaign_id, v_user_id, 'invitation.redeemed', 'campaign_invitation',
          v_invitation.id, jsonb_build_object('role', v_invitation.role));

  return query select v_invitation.campaign_id, v_invitation.role;
end
$$;

create or replace function public.change_member_role(
  p_campaign_id uuid,
  p_user_id uuid,
  p_role public.campaign_role
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_old_role public.campaign_role;
begin
  if not app.has_campaign_permission(p_campaign_id, v_actor, 'campaign.roles.manage') then
    raise exception 'Менять роли может только владелец кампании.' using errcode = '42501';
  end if;

  if p_role = 'owner' then
    raise exception 'Для передачи владения используйте transfer_campaign_ownership.' using errcode = '22023';
  end if;

  select role into v_old_role
    from public.campaign_members
   where campaign_id = p_campaign_id
     and user_id = p_user_id
     and removed_at is null
   for update;

  if v_old_role is null then
    raise exception 'Участник не найден.' using errcode = 'P0002';
  end if;

  if v_old_role = 'owner' then
    raise exception 'Роль владельца не меняется напрямую.' using errcode = '42501';
  end if;

  update public.campaign_members
     set role = p_role
   where campaign_id = p_campaign_id and user_id = p_user_id;

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id, details)
  values (p_campaign_id, v_actor, 'member.role_changed', 'profile', p_user_id,
          jsonb_build_object('from', v_old_role, 'to', p_role));
end
$$;

create or replace function public.remove_campaign_member(p_campaign_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_target_role public.campaign_role;
begin
  -- Блокировка строки участника: параллельная смена роли не пройдёт между
  -- проверкой и удалением.
  select role into v_target_role
    from public.campaign_members
   where campaign_id = p_campaign_id
     and user_id = p_user_id
     and removed_at is null
   for update;

  if v_target_role is null then
    raise exception 'Участник не найден.' using errcode = 'P0002';
  end if;

  if v_target_role = 'owner' then
    raise exception 'Владельца нельзя удалить из кампании.' using errcode = '42501';
  end if;

  if app.has_campaign_permission(p_campaign_id, v_actor, 'campaign.roles.manage') then
    -- Владелец удаляет мастера или игрока.
    null;
  elsif app.has_campaign_permission(p_campaign_id, v_actor, 'campaign.members.manage')
        and v_target_role = 'player' then
    -- Мастер удаляет только игроков.
    null;
  else
    raise exception 'Недостаточно прав для удаления участника.' using errcode = '42501';
  end if;

  update public.campaign_members
     set removed_at = now()
   where campaign_id = p_campaign_id
     and user_id = p_user_id
     and removed_at is null;

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id, details)
  values (p_campaign_id, v_actor, 'member.removed', 'profile', p_user_id,
          jsonb_build_object('role', v_target_role));
end
$$;

create or replace function public.transfer_campaign_ownership(p_campaign_id uuid, p_new_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role public.campaign_role;
  v_new_role public.campaign_role;
begin
  if not app.has_campaign_permission(p_campaign_id, v_actor, 'campaign.roles.manage') then
    raise exception 'Передать владение может только владелец.' using errcode = '42501';
  end if;

  if p_new_owner_id = v_actor then
    return;
  end if;

  -- Единый порядок блокировки строк исключает взаимную блокировку
  -- при встречных передачах владения.
  perform 1
     from public.campaign_members
    where campaign_id = p_campaign_id
      and user_id in (v_actor, p_new_owner_id)
    order by user_id
    for update;

  select role into v_actor_role
    from public.campaign_members
   where campaign_id = p_campaign_id
     and user_id = v_actor
     and removed_at is null;

  if v_actor_role is distinct from 'owner' then
    raise exception 'Передать владение может только владелец.' using errcode = '42501';
  end if;

  select role into v_new_role
    from public.campaign_members
   where campaign_id = p_campaign_id
     and user_id = p_new_owner_id
     and removed_at is null;

  if v_new_role is null then
    raise exception 'Новый владелец должен быть участником кампании.' using errcode = 'P0002';
  end if;

  perform set_config('app.owner_transfer', 'on', true);

  update public.campaign_members
     set role = 'gm'
   where campaign_id = p_campaign_id and user_id = v_actor and role = 'owner';

  update public.campaign_members
     set role = 'owner'
   where campaign_id = p_campaign_id and user_id = p_new_owner_id;

  update public.campaigns
     set owner_id = p_new_owner_id
   where id = p_campaign_id;

  perform set_config('app.owner_transfer', 'off', true);

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id, details)
  values (p_campaign_id, v_actor, 'campaign.ownership_transferred', 'profile', p_new_owner_id,
          jsonb_build_object('previous_owner', v_actor));
end
$$;

-- 4. Публичные обёртки проверок удаляются: RPC-поверхность не должна
--    позволять опрашивать членство и права произвольных пользователей.

drop function if exists public.is_campaign_member(uuid, uuid);
drop function if exists public.has_campaign_permission(uuid, uuid, text);
drop function if exists public.shares_campaign_with(uuid);

commit;
