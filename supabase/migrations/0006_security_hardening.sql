-- 0006_security_hardening.sql
-- GE-008: исправление генератора приглашений и минимизация RPC/security-definer surface.
-- Append-only migration: опубликованные миграции 0001–0005 не изменяются.

begin;

-- 1. Генератор для 30-символьного алфавита.
-- Принимаем только байты 0..239: 240 делится на 30 без остатка,
-- поэтому byte % 30 не создаёт modulo bias.
create or replace function public.generate_invitation_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  c_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes bytea;
  v_result text := '';
  v_byte integer;
  v_index integer;
begin
  while char_length(v_result) < 10 loop
    -- gen_random_uuid() использует криптографически стойкий источник случайности.
    v_bytes := pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.gen_random_uuid()::text || pg_catalog.clock_timestamp()::text,
        'UTF8'
      )
    );

    for v_index in 0 .. pg_catalog.length(v_bytes) - 1 loop
      v_byte := pg_catalog.get_byte(v_bytes, v_index);

      if v_byte < 240 then
        v_result := v_result
          || pg_catalog.substr(c_alphabet, (v_byte % 30) + 1, 1);
        exit when pg_catalog.char_length(v_result) = 10;
      end if;
    end loop;
  end loop;

  return v_result;
end
$$;

-- 2. Убираем CREATE у клиентских ролей. Владельцы схем сохраняют свои права.
revoke create on schema public from public, anon, authenticated, service_role;
revoke create on schema app from public, anon, authenticated, service_role;

-- app не публикуется PostgREST, но authenticated нужен USAGE для безопасных
-- wrapper-функций, вызываемых RLS policies.
revoke all on schema app from public, anon;
grant usage on schema app to authenticated, service_role;

-- 3. SECURITY DEFINER и служебные функции работают с пустым search_path.
-- Все объекты приложения в телах функций уже квалифицированы схемами.
alter function public.set_updated_at() set search_path = '';
alter function public.handle_new_user() set search_path = '';
alter function public.bump_campaign_settings_version() set search_path = '';
alter function public.hash_invitation_code(text) set search_path = '';
alter function public.generate_invitation_code() set search_path = '';
alter function public.create_campaign(text, text, text) set search_path = '';
alter function public.archive_campaign(uuid) set search_path = '';
alter function public.create_campaign_invitation(uuid, public.campaign_role, interval, integer) set search_path = '';
alter function public.revoke_campaign_invitation(uuid) set search_path = '';
alter function public.redeem_campaign_invitation(text) set search_path = '';
alter function public.change_member_role(uuid, uuid, public.campaign_role) set search_path = '';
alter function public.remove_campaign_member(uuid, uuid) set search_path = '';
alter function public.transfer_campaign_ownership(uuid, uuid) set search_path = '';
alter function public.guard_campaign_owner_member() set search_path = '';
alter function public.guard_campaign_owner_insert() set search_path = '';
alter function public.guard_campaign_owner() set search_path = '';

alter function app.is_campaign_member(uuid, uuid) set search_path = '';
alter function app.has_campaign_permission(uuid, uuid, text) set search_path = '';
alter function app.shares_campaign_with(uuid) set search_path = '';
alter function app.is_member(uuid) set search_path = '';
alter function app.has_permission(uuid, text) set search_path = '';

-- 4. Снимаем широкие grants. Затем выдаём только контрактные RPC.
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function public.create_campaign(text, text, text) to authenticated;
grant execute on function public.archive_campaign(uuid) to authenticated;
grant execute on function public.create_campaign_invitation(uuid, public.campaign_role, interval, integer) to authenticated;
grant execute on function public.revoke_campaign_invitation(uuid) to authenticated;
grant execute on function public.redeem_campaign_invitation(text) to authenticated;
grant execute on function public.change_member_role(uuid, uuid, public.campaign_role) to authenticated;
grant execute on function public.remove_campaign_member(uuid, uuid) to authenticated;
grant execute on function public.transfer_campaign_ownership(uuid, uuid) to authenticated;

-- service_role — доверенная серверная роль, клиенту её ключ не выдаётся.
grant execute on all functions in schema public to service_role;

-- Внутренние проверки недоступны клиенту напрямую; wrappers нужны политикам RLS.
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.is_member(uuid) to authenticated;
grant execute on function app.has_permission(uuid, text) to authenticated;
grant execute on function app.shares_campaign_with(uuid) to authenticated;
grant execute on all functions in schema app to service_role;

commit;
