-- GE-014: read-only audit of effective Supabase privileges.
-- Run against a fully migrated Supabase-compatible PostgreSQL database (local Supabase or CI shim).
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
    'public.audit_log',
    'public.character_states',
    'public.game_sessions',
    'public.session_events',
    'public.campaign_notifications',
    'public.character_attribute_write_permits',
    'public.character_attribute_purchase_operations',
    'public.character_secondary_write_permits',
    'public.character_secondary_adjustment_operations',
    'public.character_skill_write_permits',
    'public.character_skill_adjustment_operations',
    'public.campaign_trait_catalog',
    'public.character_trait_write_permits',
    'public.character_trait_adjustment_operations',
    'public.character_global_perk_operations',
    'public.character_perk_write_permits',
    'public.character_creation_operations',
    'public.character_trait_history'
  ];
  v_expected_public_rpc text[] := array[
    'create_campaign',
    'archive_campaign',
    'has_campaign_permission',
    'create_campaign_invitation',
    'revoke_campaign_invitation',
    'redeem_campaign_invitation',
    'change_member_role',
    'remove_campaign_member',
    'transfer_campaign_ownership',
    'list_campaign_characters',
    'get_character_sheet',
    'get_character_state',
    'update_character_state',
    'create_game_session',
    'get_game_session',
    'transition_game_session',
    'append_session_event',
    'cancel_session_event',
    'list_session_events',
    -- Character state, room, rolls, and materials RPCs added after the original GE-014 baseline.
    'list_campaign_character_states',
    'list_campaign_game_sessions',
    'create_roll_request',
    'submit_roll_request',
    'list_session_rolls',
    'create_self_attribute_roll',
    'list_campaign_materials',
    'save_campaign_material',
    'set_campaign_material_visibility',
    'archive_campaign_material',
    -- Character advancement RPCs.
    'get_character_point_account',
    'list_character_point_ledger',
    'list_character_trait_history',
    'award_character_points',
    'purchase_character_attribute',
    'adjust_character_attribute',
    'adjust_secondary_characteristic',
    'adjust_character_skill',
    'list_campaign_trait_catalog',
    'save_campaign_trait_catalog_entry',
    'save_campaign_trait_catalog_entry_v2',
    'save_campaign_trait_catalog_entry_v3',
    'archive_campaign_trait_catalog_entry',
    'adjust_character_trait',
    'adjust_character_trait_v2',
    'adjust_character_global_trait',
    'list_global_library_entries',
    'save_global_library_entry',
    'purchase_character_global_perk',
    'create_character_idempotent',
    'get_character_creation_result',
    'get_character_creation_status',
    'list_campaign_notifications',
    'mark_campaign_notification_read'
  ];
  v_expected_app_wrappers text[] := array[
    'is_member',
    'has_permission',
    'shares_campaign_with',
    'is_valid_character_data_v2'
  ];
  v_expected_invitation_select text[] := array[
    'id', 'campaign_id', 'created_by', 'role', 'expires_at',
    'max_uses', 'used_count', 'revoked_at', 'created_at'
  ];
  v_expected_profile_insert text[] := array[
    'id', 'display_name', 'locale', 'avatar_path'
  ];
  v_expected_profile_update text[] := array[
    'display_name', 'locale', 'avatar_path'
  ];
  v_expected_campaign_update text[] := array[
    'title', 'summary', 'description'
  ];
  v_expected_settings_update text[] := array['settings'];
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

  -- authenticated may call identity-bound wrappers and the non-disclosing schema validator.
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

  -- Verify RLS and effective table-level ACLs for every application table.
  foreach v_table in array v_public_tables loop
    if to_regclass(v_table) is null then
      raise exception 'GE-014 FAIL: expected table % is missing', v_table;
    end if;

    if not (select c.relrowsecurity
              from pg_catalog.pg_class c
             where c.oid = to_regclass(v_table)) then
      raise exception 'GE-014 FAIL: RLS is not enabled on %', v_table;
    end if;

    if has_table_privilege('anon', v_table, 'select')
       or has_table_privilege('anon', v_table, 'insert')
       or has_table_privilege('anon', v_table, 'update')
       or has_table_privilege('anon', v_table, 'delete')
       or has_table_privilege('anon', v_table, 'truncate')
       or has_table_privilege('anon', v_table, 'references')
       or has_table_privilege('anon', v_table, 'trigger')
       or has_table_privilege('anon', v_table, 'maintain') then
      raise exception 'GE-014 FAIL: anon has an unexpected table-level privilege on %', v_table;
    end if;

    if has_table_privilege('authenticated', v_table, 'insert')
       or has_table_privilege('authenticated', v_table, 'update')
       or has_table_privilege('authenticated', v_table, 'delete')
       or has_table_privilege('authenticated', v_table, 'truncate')
       or has_table_privilege('authenticated', v_table, 'references')
       or has_table_privilege('authenticated', v_table, 'trigger')
       or has_table_privilege('authenticated', v_table, 'maintain') then
      raise exception 'GE-014 FAIL: authenticated has an unexpected broad write/admin privilege on %', v_table;
    end if;

    if v_table = 'public.campaign_invitations' then
      if has_table_privilege('authenticated', v_table, 'select') then
        raise exception 'GE-014 FAIL: campaign_invitations has broad table SELECT instead of column allowlist';
      end if;
    elsif v_table = any(array[
      'public.character_states', 'public.game_sessions', 'public.session_events',
      'public.campaign_notifications', 'public.character_attribute_write_permits',
      'public.character_attribute_purchase_operations', 'public.character_secondary_write_permits',
      'public.character_secondary_adjustment_operations', 'public.character_skill_write_permits',
      'public.character_skill_adjustment_operations', 'public.character_trait_write_permits',
      'public.character_trait_adjustment_operations', 'public.character_global_trait_operations', 'public.character_global_perk_operations', 'public.character_perk_write_permits', 'public.character_creation_operations', 'public.character_trait_history'
    ]) then
      if has_table_privilege('authenticated', v_table, 'select') then
        raise exception 'GE-014 FAIL: % must be readable only through filtered RPCs', v_table;
      end if;
    elsif not has_table_privilege('authenticated', v_table, 'select') then
      raise exception 'GE-014 FAIL: authenticated is missing table SELECT on %', v_table;
    end if;
  end loop;
  raise notice 'PASS: RLS is enabled; anon has no table privileges; authenticated has only intended table-level SELECT';

  -- No broad default table grants may be inherited by future public application tables.
  if exists (
    select 1
      from pg_catalog.pg_default_acl d
      cross join lateral pg_catalog.aclexplode(d.defaclacl) a
     where d.defaclrole = 'postgres'::regrole
       and d.defaclobjtype = 'r'
       and (d.defaclnamespace = 0 or d.defaclnamespace = 'public'::regnamespace)
       and a.grantee in ('anon'::regrole, 'authenticated'::regrole)
  ) then
    raise exception 'GE-014 FAIL: postgres default table privileges still grant access to anon/authenticated';
  end if;
  raise notice 'PASS: postgres default table privileges do not grant clients access';

  -- Verify sensitive and privileged columns are not exposed by column grants.
  if has_column_privilege('authenticated', 'public.campaign_invitations', 'token_hash', 'select')
     or has_column_privilege('anon', 'public.campaign_invitations', 'token_hash', 'select') then
    raise exception 'GE-014 FAIL: token_hash is readable by a client role';
  end if;

  -- Verify the complete intended profile INSERT/UPDATE allowlists.
  foreach v_column in array v_expected_profile_insert loop
    if not has_column_privilege('authenticated', 'public.profiles', v_column, 'insert') then
      raise exception 'GE-014 FAIL: expected profiles INSERT column grant is missing: %', v_column;
    end if;
  end loop;
  foreach v_column in array v_expected_profile_update loop
    if not has_column_privilege('authenticated', 'public.profiles', v_column, 'update') then
      raise exception 'GE-014 FAIL: expected profiles UPDATE column grant is missing: %', v_column;
    end if;
  end loop;

  if exists (
    select 1
      from pg_catalog.pg_attribute a
     where a.attrelid = 'public.profiles'::regclass
       and a.attnum > 0
       and not a.attisdropped
       and (
         (has_column_privilege('authenticated', 'public.profiles', a.attname, 'insert')
           and not (a.attname::text = any(v_expected_profile_insert)))
         or
         (has_column_privilege('authenticated', 'public.profiles', a.attname, 'update')
           and not (a.attname::text = any(v_expected_profile_update)))
       )
  ) then
    raise exception 'GE-014 FAIL: profiles has a client INSERT/UPDATE grant outside its column allowlist';
  end if;

  -- Verify the complete campaign and settings UPDATE allowlists.
  foreach v_column in array v_expected_campaign_update loop
    if not has_column_privilege('authenticated', 'public.campaigns', v_column, 'update') then
      raise exception 'GE-014 FAIL: expected campaigns UPDATE column grant is missing: %', v_column;
    end if;
  end loop;
  if exists (
    select 1
      from pg_catalog.pg_attribute a
     where a.attrelid = 'public.campaigns'::regclass
       and a.attnum > 0
       and not a.attisdropped
       and has_column_privilege('authenticated', 'public.campaigns', a.attname, 'update')
       and not (a.attname::text = any(v_expected_campaign_update))
  ) then
    raise exception 'GE-014 FAIL: campaigns has an UPDATE grant outside its column allowlist';
  end if;

  foreach v_column in array v_expected_settings_update loop
    if not has_column_privilege('authenticated', 'public.campaign_settings', v_column, 'update') then
      raise exception 'GE-014 FAIL: expected campaign_settings UPDATE column grant is missing: %', v_column;
    end if;
  end loop;
  if exists (
    select 1
      from pg_catalog.pg_attribute a
     where a.attrelid = 'public.campaign_settings'::regclass
       and a.attnum > 0
       and not a.attisdropped
       and has_column_privilege('authenticated', 'public.campaign_settings', a.attname, 'update')
       and not (a.attname::text = any(v_expected_settings_update))
  ) then
    raise exception 'GE-014 FAIL: campaign_settings has an UPDATE grant outside its column allowlist';
  end if;

  -- Verify the invitation SELECT allowlist exactly; token_hash remains excluded.
  foreach v_column in array v_expected_invitation_select loop
    if not has_column_privilege('authenticated', 'public.campaign_invitations', v_column, 'select') then
      raise exception 'GE-014 FAIL: expected invitation SELECT column grant is missing: %', v_column;
    end if;
  end loop;
  if exists (
    select 1
      from pg_catalog.pg_attribute a
     where a.attrelid = 'public.campaign_invitations'::regclass
       and a.attnum > 0
       and not a.attisdropped
       and has_column_privilege('authenticated', 'public.campaign_invitations', a.attname, 'select')
       and not (a.attname::text = any(v_expected_invitation_select))
  ) then
    raise exception 'GE-014 FAIL: campaign_invitations has a SELECT grant outside its column allowlist';
  end if;

  if has_column_privilege('authenticated', 'public.campaigns', 'owner_id', 'update')
     or has_column_privilege('authenticated', 'public.campaigns', 'status', 'update')
     or has_column_privilege('authenticated', 'public.campaign_settings', 'updated_by', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'id', 'update')
     or has_column_privilege('authenticated', 'public.profiles', 'created_at', 'insert')
     or has_column_privilege('authenticated', 'public.profiles', 'updated_at', 'insert') then
    raise exception 'GE-014 FAIL: a protected column has an unexpected client write grant';
  end if;
  raise notice 'PASS: sensitive fields are hidden and all client column grants match explicit allowlists';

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
