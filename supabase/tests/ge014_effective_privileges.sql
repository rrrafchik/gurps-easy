-- GE-014: read-only audit of effective Supabase privileges.
-- Run against the local Supabase database only.
-- This script performs catalog/ACL reads only; it creates or modifies no objects/data.

\set ON_ERROR_STOP on
begin read only;

do $audit$
declare
  v_table text;
  v_column text;
  v_required_function text;
  v_public_tables text[] := array[
    'public.profiles',
    'public.campaigns',
    'public.campaign_members',
    'public.permissions',
    'public.role_permissions',
    'public.campaign_settings',
    'public.campaign_invitations',
    'public.audit_log'
  ];
  v_expected_public_rpc text[] := array[
    'create_campaign',
    'archive_campaign',
    'create_campaign_invitation',
    'revoke_campaign_invitation',
    'redeem_campaign_invitation',
    'change_member_role',
    'remove_campaign_member',
    'transfer_campaign_ownership'
  ];
  v_expected_app_wrappers text[] := array[
    'is_member',
    'has_permission',
    'shares_campaign_with'
  ];
begin
  -- Roles and schema access.
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'anon')
     or not exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated')
     or not exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    raise exception 'GE-014 FAIL: one or more expected Supabase roles are missing';
  end if;
  raise notice 'PASS: expected Supabase roles exist';

  if has_schema_privilege('anon', 'app', 'usage')
     or has_schema_privilege('anon', 'app', 'create')
     or has_schema_privilege('authenticated', 'app', 'create')
     or has_schema_privilege('authenticated', 'public', 'create')
     or has_schema_privilege('anon', 'public', 'create')
     or has_schema_privilege('service_role', 'public', 'create')
     or has_schema_privilege('service_role', 'app', 'create') then
    raise exception 'GE-014 FAIL: unexpected schema USAGE/CREATE privilege';
  end if;
  if not has_schema_privilege('authenticated', 'app', 'usage')
     or not has_schema_privilege('authenticated', 'public', 'usage')
     or not has_schema_privilege('anon', 'public', 'usage') then
    raise exception 'GE-014 FAIL: expected schema USAGE privilege is missing';
  end if;
  raise notice 'PASS: schema USAGE/CREATE privileges match the contract';

  -- anon must not execute any application function, including through PUBLIC grants.
  if exists (
    select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app')
       and has_function_privilege('anon', p.oid, 'execute')
  ) then
    raise exception 'GE-014 FAIL: anon can execute an application function in public/app';
  end if;
  raise notice 'PASS: anon has no EXECUTE on public/app functions';

  -- authenticated gets only the documented business RPC allowlist in public.
  if exists (
    select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not (p.proname = any(v_expected_public_rpc))
  ) then
    raise exception 'GE-014 FAIL: authenticated has EXECUTE on an unexpected public function';
  end if;

  foreach v_required_function in array v_expected_public_rpc loop
    if not exists (
      select 1
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname = v_required_function
         and has_function_privilege('authenticated', p.oid, 'execute')
    ) then
      raise exception 'GE-014 FAIL: authenticated is missing expected public RPC %', v_required_function;
    end if;
  end loop;
  raise notice 'PASS: authenticated public EXECUTE matches the business RPC allowlist';

  -- authenticated may call only wrappers that bind identity to auth.uid().
  if exists (
    select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'app'
       and has_function_privilege('authenticated', p.oid, 'execute')
       and not (p.proname = any(v_expected_app_wrappers))
  ) then
    raise exception 'GE-014 FAIL: authenticated can execute an internal app function';
  end if;

  foreach v_required_function in array v_expected_app_wrappers loop
    if not exists (
      select 1
        from pg_catalog.pg_proc p
        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'app'
         and p.proname = v_required_function
         and has_function_privilege('authenticated', p.oid, 'execute')
    ) then
      raise exception 'GE-014 FAIL: authenticated is missing expected app wrapper %', v_required_function;
    end if;
  end loop;

  if has_function_privilege('authenticated', 'app.is_campaign_member(uuid,uuid)', 'execute')
     or has_function_privilege('authenticated', 'app.has_campaign_permission(uuid,uuid,text)', 'execute') then
    raise exception 'GE-014 FAIL: authenticated can execute internal app permission helpers';
  end if;
  raise notice 'PASS: authenticated app EXECUTE is restricted to safe RLS wrappers';

  -- service_role is the trusted backend role and must retain the intended bypass/EXECUTE access.
  if not (select rolbypassrls from pg_catalog.pg_roles where rolname = 'service_role') then
    raise exception 'GE-014 FAIL: service_role does not have BYPASSRLS';
  end if;
  if exists (
    select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app')
       and not has_function_privilege('service_role', p.oid, 'execute')
  ) then
    raise exception 'GE-014 FAIL: service_role is missing EXECUTE on a public/app function';
  end if;
  raise notice 'PASS: service_role retains BYPASSRLS and application function EXECUTE';

  -- Every application table has RLS enabled; anon has no table SELECT.
  foreach v_table in array v_public_tables loop
    if to_regclass(v_table) is null then
      raise exception 'GE-014 FAIL: expected table % is missing', v_table;
    end if;
    if not (select c.relrowsecurity
              from pg_catalog.pg_class c
             where c.oid = to_regclass(v_table)) then
      raise exception 'GE-014 FAIL: RLS is not enabled on %', v_table;
    end if;
    if has_table_privilege('anon', v_table, 'select') then
      raise exception 'GE-014 FAIL: anon has table SELECT on %', v_table;
    end if;
    if has_table_privilege('authenticated', v_table, 'delete') then
      raise exception 'GE-014 FAIL: authenticated has table DELETE on %', v_table;
    end if;
  end loop;
  raise notice 'PASS: RLS is enabled on all eight application tables; anon SELECT and client DELETE are absent';

  -- Verify sensitive and privileged columns are not exposed by column grants.
  if has_column_privilege('authenticated', 'public.campaign_invitations', 'token_hash', 'select')
     or has_column_privilege('anon', 'public.campaign_invitations', 'token_hash', 'select') then
    raise exception 'GE-014 FAIL: token_hash is readable by a client role';
  end if;
  if has_column_privilege('authenticated', 'public.campaigns', 'owner_id', 'update')
     or has_column_privilege('authenticated', 'public.campaigns', 'status', 'update')
     or has_column_privilege('authenticated', 'public.campaign_settings', 'updated_by', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'id', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'created_at', 'insert')
     or has_column_privilege('authenticated', 'public.profiles', 'updated_at', 'insert') then
    raise exception 'GE-014 FAIL: a protected column has an unexpected client write grant';
  end if;
  if not has_column_privilege('authenticated', 'public.campaigns', 'title', 'update')
     or not has_column_privilege('authenticated', 'public.campaign_settings', 'settings', 'update')
     or not has_column_privilege('authenticated', 'public.profiles', 'display_name', 'update')
     or not has_column_privilege('authenticated', 'public.profiles', 'id', 'insert')
     or not has_column_privilege('authenticated', 'public.profiles', 'display_name', 'insert') then
    raise exception 'GE-014 FAIL: an expected narrow client column grant is missing';
  end if;
  raise notice 'PASS: token_hash and protected columns are not exposed; intended narrow column grants exist';

  -- SECURITY DEFINER must be owned by a trusted role and use an empty search_path.
  if exists (
    select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      join pg_catalog.pg_roles r on r.oid = p.proowner
     where n.nspname in ('public', 'app')
       and p.prosecdef
       and (
         not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
         or r.rolname in ('anon', 'authenticated', 'service_role')
       )
  ) then
    raise exception 'GE-014 FAIL: SECURITY DEFINER has non-empty search_path or an untrusted owner';
  end if;
  raise notice 'PASS: SECURITY DEFINER functions have empty search_path and trusted owners';

  raise notice 'GE-014 RESULT: ALL READ-ONLY PRIVILEGE CHECKS PASSED';
end
$audit$;

rollback;
