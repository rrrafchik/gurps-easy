-- 0007_security_regressions.sql
-- GE-010: закрытие информационных оракулов, валидация приглашений
-- и ограничение клиентских column grants.
-- Append-only: миграции 0001–0006 не изменяются.

begin;

-- 1. Убираем различие между несуществующим приглашением и приглашением,
--    на которое вызывающий не имеет права.
create or replace function public.revoke_campaign_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_campaign_id uuid;
begin
  select i.campaign_id
    into v_campaign_id
    from public.campaign_invitations as i
   where i.id = p_invitation_id
   for update;

  if v_campaign_id is null
     or not app.has_campaign_permission(v_campaign_id, v_user_id, 'invitation.revoke') then
    raise exception 'Приглашение недоступно.' using errcode = '42501';
  end if;

  update public.campaign_invitations
     set revoked_at = pg_catalog.now()
   where id = p_invitation_id
     and revoked_at is null;

  if not found then
    return;
  end if;

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id)
  values (v_campaign_id, v_user_id, 'invitation.revoked', 'campaign_invitation', p_invitation_id);
end
$$;

-- 2. Сначала проверяем базовые полномочия, затем читаем роль цели.
--    Для GM отсутствующий участник и участник с ролью GM/owner дают
--    одинаковый отказ. Владелец сохраняет различение "не найден".
create or replace function public.remove_campaign_member(p_campaign_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_can_manage_roles boolean;
  v_can_manage_members boolean;
  v_target_role public.campaign_role;
begin
  v_can_manage_roles :=
    app.has_campaign_permission(p_campaign_id, v_actor, 'campaign.roles.manage');
  v_can_manage_members :=
    app.has_campaign_permission(p_campaign_id, v_actor, 'campaign.members.manage');

  if not v_can_manage_roles and not v_can_manage_members then
    raise exception 'Недостаточно прав для удаления участника.' using errcode = '42501';
  end if;

  select m.role
    into v_target_role
    from public.campaign_members as m
   where m.campaign_id = p_campaign_id
     and m.user_id = p_user_id
     and m.removed_at is null
   for update;

  if not v_can_manage_roles and v_target_role is distinct from 'player'::public.campaign_role then
    raise exception 'Недостаточно прав для удаления участника.' using errcode = '42501';
  end if;

  if v_target_role is null then
    raise exception 'Участник не найден.' using errcode = 'P0002';
  end if;

  if v_target_role = 'owner' then
    raise exception 'Владельца нельзя удалить из кампании.' using errcode = '42501';
  end if;

  update public.campaign_members
     set removed_at = pg_catalog.now()
   where campaign_id = p_campaign_id
     and user_id = p_user_id
     and removed_at is null;

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id, details)
  values (p_campaign_id, v_actor, 'member.removed', 'profile', p_user_id,
          pg_catalog.jsonb_build_object('role', v_target_role));
end
$$;

-- 3. Проверка аргументов, NULL сохраняет прежнюю семантику defaults:
--    NULL max_uses -> 1; NULL expires_in -> 7 days.
--    Коллизия token_hash обрабатывается ограниченным числом повторов.
create or replace function public.create_campaign_invitation(
  p_campaign_id uuid,
  p_role public.campaign_role default 'player',
  p_expires_in interval default interval '7 days',
  p_max_uses integer default 1
)
returns table (invitation_id uuid, code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_code text;
  v_id uuid;
  v_expires timestamptz;
  v_max_uses integer := pg_catalog.coalesce(p_max_uses, 1);
  v_duration interval := pg_catalog.coalesce(p_expires_in, interval '7 days');
  v_attempt integer;
  v_constraint_name text;
begin
  if not app.has_campaign_permission(p_campaign_id, v_user_id, 'invitation.create') then
    raise exception 'Недостаточно прав для создания приглашения.' using errcode = '42501';
  end if;

  if p_role is null or p_role = 'owner' then
    raise exception 'Недопустимая роль приглашения.' using errcode = '22023';
  end if;

  if v_max_uses < 1 or v_max_uses > 1000 then
    raise exception 'Количество использований должно быть от 1 до 1000.' using errcode = '22023';
  end if;

  if v_duration <= interval '0' or not pg_catalog.isfinite(v_duration) then
    raise exception 'Срок действия приглашения должен быть положительным конечным интервалом.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
      from public.campaigns as c
     where c.id = p_campaign_id
       and c.archived_at is null
  ) then
    raise exception 'Кампания недоступна для приглашений.' using errcode = 'P0002';
  end if;

  begin
    v_expires := pg_catalog.now() + v_duration;
  exception
    when datetime_field_overflow then
      raise exception 'Срок действия приглашения выходит за допустимый диапазон.'
        using errcode = '22023';
  end;

  if not pg_catalog.isfinite(v_expires) or v_expires <= pg_catalog.now() then
    raise exception 'Срок действия приглашения выходит за допустимый диапазон.'
      using errcode = '22023';
  end if;

  for v_attempt in 1..5 loop
    v_code := public.generate_invitation_code();
    v_id := null;

    begin
      insert into public.campaign_invitations
        (campaign_id, created_by, role, token_hash, expires_at, max_uses)
      values
        (p_campaign_id, v_user_id, p_role, public.hash_invitation_code(v_code),
         v_expires, v_max_uses)
      returning id into v_id;
    exception
      when unique_violation then
        get stacked diagnostics v_constraint_name = constraint_name;
        if v_constraint_name = 'campaign_invitations_token_hash_key' then
          v_id := null;
        else
          raise;
        end if;
    end;

    exit when v_id is not null;
  end loop;

  if v_id is null then
    raise exception 'Не удалось создать уникальный код приглашения после нескольких попыток.'
      using errcode = '54000';
  end if;

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id, details)
  values (p_campaign_id, v_user_id, 'invitation.created', 'campaign_invitation', v_id,
          pg_catalog.jsonb_build_object('role', p_role, 'max_uses', v_max_uses));

  return query select v_id, v_code, v_expires;
end
$$;

-- 4. Временные метки профиля выставляются сервером. Клиент может вставлять
--    только бизнес-поля профиля; trigger handle_new_user работает от владельца.
revoke insert on table public.profiles from authenticated;
grant insert (id, display_name, locale, avatar_path)
  on table public.profiles to authenticated;

-- 5. updated_by нельзя подделать через клиентский UPDATE. Значение выставляет
--    триггер из текущей аутентифицированной сессии.
revoke update (updated_by) on table public.campaign_settings from authenticated;

create or replace function public.bump_campaign_settings_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  new.updated_at := pg_catalog.now();
  new.updated_by := auth.uid();
  return new;
end
$$;

commit;
