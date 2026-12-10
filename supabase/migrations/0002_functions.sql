-- 0002_functions.sql
-- Вспомогательные функции, операции и защитные триггеры.

-- 1. Хеш и генерация кодов приглашений

create or replace function public.hash_invitation_code(p_code text)
returns bytea
language sql
immutable
set search_path = public, pg_temp
as $$
  select sha256(
    convert_to(
      regexp_replace(upper(btrim(coalesce(p_code, ''))), '[^A-Z0-9]', '', 'g'),
      'UTF8'
    )
  );
$$;

create or replace function public.generate_invitation_code()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  c_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes bytea;
  v_result text := '';
  v_acc integer := 0;
  v_bits integer := 0;
  v_byte integer;
  v_index integer;
begin
  v_bytes := sha256(
    convert_to(
      gen_random_uuid()::text || clock_timestamp()::text || random()::text,
      'UTF8'
    )
  );

  for v_index in 0 .. length(v_bytes) - 1 loop
    v_byte := get_byte(v_bytes, v_index);
    v_acc := (v_acc << 8) | v_byte;
    v_bits := v_bits + 8;

    while v_bits >= 5 and char_length(v_result) < 10 loop
      v_bits := v_bits - 5;
      v_result := v_result || substr(c_alphabet, ((v_acc >> v_bits) & 31) + 1, 1);
      v_acc := v_acc & ((1 << v_bits) - 1);
    end loop;

    exit when char_length(v_result) = 10;
  end loop;

  return v_result;
end
$$;

-- 2. Проверки доступа

create or replace function public.is_campaign_member(p_campaign_id uuid, p_user_id uuid)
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

create or replace function public.has_campaign_permission(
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

create or replace function public.shares_campaign_with(p_user_id uuid)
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

-- 3. Кампании

create or replace function public.create_campaign(
  p_title text,
  p_summary text default null,
  p_description text default null
)
returns public.campaigns
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_campaign public.campaigns;
begin
  if v_user_id is null then
    raise exception 'Требуется вход.' using errcode = '28000';
  end if;

  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Название кампании не может быть пустым.' using errcode = '22023';
  end if;

  insert into public.campaigns (owner_id, title, summary, description, status)
  values (v_user_id, btrim(p_title), nullif(btrim(p_summary), ''), p_description, 'active')
  returning * into v_campaign;

  insert into public.campaign_members (campaign_id, user_id, role)
  values (v_campaign.id, v_user_id, 'owner');

  insert into public.campaign_settings (campaign_id) values (v_campaign.id);

  insert into public.audit_log (campaign_id, actor_id, action, entity_type, entity_id, details)
  values (v_campaign.id, v_user_id, 'campaign.created', 'campaign', v_campaign.id,
          jsonb_build_object('title', v_campaign.title));

  return v_campaign;
end
$$;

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
  if not public.has_campaign_permission(p_campaign_id, v_user_id, 'campaign.archive') then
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

-- 4. Приглашения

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
  if not public.has_campaign_permission(p_campaign_id, v_user_id, 'invitation.create') then
    raise exception 'Недостаточно прав для создания приглашения.' using errcode = '42501';
  end if;

  if p_role = 'owner' then
    raise exception 'Нельзя пригласить второго владельца.' using errcode = '22023';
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
   where id = p_invitation_id;

  if v_campaign_id is null then
    raise exception 'Приглашение не найдено.' using errcode = 'P0002';
  end if;

  if not public.has_campaign_permission(v_campaign_id, v_user_id, 'invitation.revoke') then
    raise exception 'Недостаточно прав для отзыва приглашения.' using errcode = '42501';
  end if;

  update public.campaign_invitations
     set revoked_at = now()
   where id = p_invitation_id and revoked_at is null;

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

  select * into v_invitation
    from public.campaign_invitations i
   where i.token_hash = public.hash_invitation_code(p_code)
     and i.revoked_at is null
     and i.expires_at > now()
     and i.used_count < i.max_uses;

  if not found then
    raise exception 'Код не подходит или устарел.' using errcode = 'P0001';
  end if;

  select c.status into v_status
    from public.campaigns c
   where c.id = v_invitation.campaign_id;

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

-- 5. Участники и роли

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
  if not public.has_campaign_permission(p_campaign_id, v_actor, 'campaign.roles.manage') then
    raise exception 'Менять роли может только владелец кампании.' using errcode = '42501';
  end if;

  if p_role = 'owner' then
    raise exception 'Для передачи владения используйте transfer_campaign_ownership.' using errcode = '22023';
  end if;

  select role into v_old_role
    from public.campaign_members
   where campaign_id = p_campaign_id
     and user_id = p_user_id
     and removed_at is null;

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
  v_is_owner boolean;
begin
  select role into v_target_role
    from public.campaign_members
   where campaign_id = p_campaign_id
     and user_id = p_user_id
     and removed_at is null;

  if v_target_role is null then
    raise exception 'Участник не найден.' using errcode = 'P0002';
  end if;

  if v_target_role = 'owner' then
    raise exception 'Владельца нельзя удалить из кампании.' using errcode = '42501';
  end if;

  v_is_owner := public.has_campaign_permission(p_campaign_id, v_actor, 'campaign.roles.manage');

  if not v_is_owner then
    if not public.has_campaign_permission(p_campaign_id, v_actor, 'campaign.members.manage')
       or v_target_role <> 'player' then
      raise exception 'Недостаточно прав для удаления участника.' using errcode = '42501';
    end if;
  end if;

  update public.campaign_members
     set removed_at = now()
   where campaign_id = p_campaign_id and user_id = p_user_id;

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
  v_new_role public.campaign_role;
begin
  if not public.has_campaign_permission(p_campaign_id, v_actor, 'campaign.roles.manage') then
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

  if v_new_role = 'owner' then
    return;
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

-- 6. Защитные триггеры

create or replace function public.guard_campaign_owner_member()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_allow boolean := coalesce(current_setting('app.owner_transfer', true), 'off') = 'on';
begin
  if tg_op = 'DELETE' then
    if old.role = 'owner' and not v_allow then
      raise exception 'Владельца нельзя удалить из кампании.' using errcode = '42501';
    end if;
    return old;
  end if;

  if old.role = 'owner'
     and (new.role <> 'owner' or new.removed_at is not null)
     and not v_allow then
    raise exception 'Роль владельца меняется только передачей владения.' using errcode = '42501';
  end if;

  return new;
end
$$;

create trigger campaign_members_guard_owner
before update or delete on public.campaign_members
for each row execute function public.guard_campaign_owner_member();

create or replace function public.guard_campaign_owner_insert()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.role = 'owner' then
    if not exists (
      select 1 from public.campaigns c
       where c.id = new.campaign_id and c.owner_id = new.user_id
    ) then
      raise exception 'Владелец кампании должен совпадать с campaigns.owner_id.' using errcode = '23514';
    end if;
  end if;
  return new;
end
$$;

create trigger campaign_members_guard_owner_insert
before insert on public.campaign_members
for each row execute function public.guard_campaign_owner_insert();

create or replace function public.guard_campaign_owner()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.owner_id <> old.owner_id
     and coalesce(current_setting('app.owner_transfer', true), 'off') <> 'on' then
    raise exception 'Владелец меняется только через transfer_campaign_ownership().' using errcode = '42501';
  end if;
  return new;
end
$$;

create trigger campaigns_guard_owner
before update on public.campaigns
for each row execute function public.guard_campaign_owner();

-- 7. Права на функции

revoke execute on all functions in schema public from public;

grant execute on function public.hash_invitation_code(text) to authenticated;
grant execute on function public.is_campaign_member(uuid, uuid) to authenticated;
grant execute on function public.has_campaign_permission(uuid, uuid, text) to authenticated;
grant execute on function public.shares_campaign_with(uuid) to authenticated;
grant execute on function public.create_campaign(text, text, text) to authenticated;
grant execute on function public.archive_campaign(uuid) to authenticated;
grant execute on function public.create_campaign_invitation(uuid, public.campaign_role, interval, integer) to authenticated;
grant execute on function public.revoke_campaign_invitation(uuid) to authenticated;
grant execute on function public.redeem_campaign_invitation(text) to authenticated;
grant execute on function public.change_member_role(uuid, uuid, public.campaign_role) to authenticated;
grant execute on function public.remove_campaign_member(uuid, uuid) to authenticated;
grant execute on function public.transfer_campaign_ownership(uuid, uuid) to authenticated;
