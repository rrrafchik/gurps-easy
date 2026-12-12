-- 0008_invitation_role_permissions.sql
-- GE-011: сохраняем ограничение на выдачу роли GM после валидации приглашений.
-- Append-only: опубликованные миграции 0001–0007 не изменяются.

begin;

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
  v_max_uses integer := coalesce(p_max_uses, 1);
  v_duration interval := coalesce(p_expires_in, interval '7 days');
  v_attempt integer;
  v_constraint_name text;
begin
  if not app.has_campaign_permission(p_campaign_id, v_user_id, 'invitation.create') then
    raise exception 'Недостаточно прав для создания приглашения.' using errcode = '42501';
  end if;

  if p_role is null or p_role = 'owner' then
    raise exception 'Недопустимая роль приглашения.' using errcode = '22023';
  end if;

  -- GM может приглашать игроков, но выдавать роль GM может только владелец.
  if p_role = 'gm'
     and not app.has_campaign_permission(p_campaign_id, v_user_id, 'campaign.roles.manage') then
    raise exception 'Только владелец может приглашать мастеров.' using errcode = '42501';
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

commit;
