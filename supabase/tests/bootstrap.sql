-- bootstrap.sql
-- Совместимость с Supabase для обычного PostgreSQL.
-- Выполняется ТОЛЬКО в тестовой базе, до миграций.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  email text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- В тестах request.jwt.claims намеренно сбрасывается в пустую строку.
-- NULLIF должен обработать это так же, как отсутствие JWT claims в Supabase.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid;
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant select on auth.users to service_role;

-- Тестовые помощники (не входят в приложение)

create schema if not exists tests;

create or replace function tests.assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'FAIL: %', p_message;
  end if;
end
$$;

create or replace function tests.assert_raises(
  p_sql text,
  p_expected_state text,
  p_message text
)
returns void
language plpgsql
as $$
declare
  v_state text;
  v_error text;
begin
  begin
    execute p_sql;
  exception
    when others then
      v_state := sqlstate;
      v_error := sqlerrm;
      if v_state is distinct from p_expected_state then
        raise exception 'FAIL: % — ожидался SQLSTATE %, получен % (%)',
          p_message, p_expected_state, v_state, v_error;
      end if;
      return;
  end;

  raise exception 'FAIL: ожидалась ошибка SQLSTATE % — %', p_expected_state, p_message;
end
$$;

grant usage on schema tests to authenticated, anon, service_role;
grant execute on all functions in schema tests to authenticated, anon, service_role;
