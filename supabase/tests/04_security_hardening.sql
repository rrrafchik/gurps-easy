\set ON_ERROR_STOP on
begin;

-- GE-008: регрессия генератора и эффективных SQL grants.

select tests.assert(
  char_length('23456789ABCDEFGHJKMNPQRSTVWXYZ') = 30,
  'алфавит содержит ровно 30 символов'
);

select tests.assert(
  (
    select pg_catalog.bool_and(
      pg_catalog.char_length(code) = 10
      and code ~ '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{10}$'
    )
    from (
      select public.generate_invitation_code() as code
      from pg_catalog.generate_series(1, 1000)
    ) as generated
  ),
  '1000 кодов имеют ровно 10 символов из разрешённого алфавита'
);

select tests.assert(
  not exists (
    select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and has_function_privilege('anon', p.oid, 'execute')
  ),
  'anon не имеет EXECUTE ни на одну функцию public'
);

select p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid) as arguments
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and has_function_privilege('authenticated',p.oid,'execute')
   and p.proname not in ('create_campaign','archive_campaign','create_campaign_invitation','revoke_campaign_invitation','redeem_campaign_invitation','change_member_role','remove_campaign_member','transfer_campaign_ownership','has_campaign_permission','list_campaign_characters','get_character_sheet','get_character_state','update_character_state','list_campaign_character_states','create_game_session','get_game_session','list_campaign_game_sessions','transition_game_session','append_session_event','cancel_session_event','list_session_events','create_roll_request','create_self_attribute_roll','submit_roll_request','list_session_rolls','list_campaign_materials','save_campaign_material','set_campaign_material_visibility','archive_campaign_material','get_character_point_account','list_character_point_ledger','list_character_trait_history','award_character_points','purchase_character_attribute','adjust_character_attribute','adjust_secondary_characteristic','adjust_character_skill','list_campaign_trait_catalog','save_campaign_trait_catalog_entry','save_campaign_trait_catalog_entry_v2','save_campaign_trait_catalog_entry_v3','archive_campaign_trait_catalog_entry','adjust_character_trait','adjust_character_trait_v2','adjust_character_global_trait','list_global_library_entries','save_global_library_entry','purchase_character_global_perk','list_campaign_notifications','mark_campaign_notification_read');

select tests.assert(
  not exists (
    select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and has_function_privilege('authenticated', p.oid, 'execute')
       and p.proname not in (
         'create_campaign', 'archive_campaign', 'create_campaign_invitation',
         'revoke_campaign_invitation', 'redeem_campaign_invitation',
         'change_member_role', 'remove_campaign_member', 'transfer_campaign_ownership',
         'has_campaign_permission', 'list_campaign_characters', 'get_character_sheet',
         'get_character_state', 'update_character_state', 'list_campaign_character_states', 'create_game_session',
         'get_game_session', 'list_campaign_game_sessions', 'transition_game_session', 'append_session_event',
         'cancel_session_event', 'list_session_events', 'create_roll_request', 'create_self_attribute_roll', 'submit_roll_request', 'list_session_rolls', 'list_campaign_materials', 'save_campaign_material', 'set_campaign_material_visibility', 'archive_campaign_material', 'get_character_point_account', 'list_character_point_ledger', 'list_character_trait_history', 'award_character_points',
         'purchase_character_attribute', 'adjust_character_attribute', 'adjust_secondary_characteristic',
         'list_campaign_notifications', 'mark_campaign_notification_read', 'adjust_character_skill',
          'list_campaign_trait_catalog', 'save_campaign_trait_catalog_entry', 'save_campaign_trait_catalog_entry_v2',
          'save_campaign_trait_catalog_entry_v3', 'archive_campaign_trait_catalog_entry', 'adjust_character_trait', 'adjust_character_trait_v2', 'adjust_character_global_trait',
         'list_global_library_entries', 'save_global_library_entry',
         'purchase_character_global_perk', 'create_character_idempotent', 'get_character_creation_result', 'get_character_creation_status'
       )
  ),
  'authenticated имеет EXECUTE только на allowlist бизнес-RPC'
);

select tests.assert(
  not has_function_privilege('anon', 'public.generate_invitation_code()', 'execute'),
  'anon не может вызывать генератор приглашений'
);

select tests.assert(
  not has_function_privilege('authenticated', 'public.generate_invitation_code()', 'execute'),
  'authenticated не может вызывать генератор напрямую'
);

select tests.assert(
  not has_function_privilege('authenticated', 'public.hash_invitation_code(text)', 'execute'),
  'authenticated не может вызывать служебный хешер напрямую'
);

select tests.assert(
  has_function_privilege('authenticated', 'public.create_campaign(text,text,text)', 'execute'),
  'authenticated может вызывать create_campaign'
);

select tests.assert(
  has_function_privilege('authenticated', 'public.create_campaign_invitation(uuid,public.campaign_role,interval,integer)', 'execute'),
  'authenticated может вызывать create_campaign_invitation'
);

select tests.assert(
  has_function_privilege('authenticated', 'public.redeem_campaign_invitation(text)', 'execute'),
  'authenticated может вызывать redeem_campaign_invitation'
);

select tests.assert(
  not has_function_privilege('authenticated', 'app.is_campaign_member(uuid,uuid)', 'execute'),
  'authenticated не может вызывать внутреннюю проверку произвольного пользователя'
);

select tests.assert(
  not has_function_privilege('authenticated', 'app.has_campaign_permission(uuid,uuid,text)', 'execute'),
  'authenticated не может вызывать внутреннюю проверку чужих разрешений'
);

select tests.assert(
  has_function_privilege('authenticated', 'app.is_member(uuid)', 'execute'),
  'authenticated может вызывать безопасную обёртку is_member'
);

select tests.assert(
  has_function_privilege('authenticated', 'app.has_permission(uuid,text)', 'execute'),
  'authenticated может вызывать безопасную обёртку has_permission'
);

select tests.assert(
  not has_schema_privilege('anon', 'public', 'create')
  and not has_schema_privilege('authenticated', 'public', 'create'),
  'клиентские роли не могут создавать объекты в public'
);

select tests.assert(
  not has_schema_privilege('anon', 'app', 'create')
  and not has_schema_privilege('authenticated', 'app', 'create'),
  'клиентские роли не могут создавать объекты в app'
);

select tests.assert(
  not exists (
    select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app')
       and p.prosecdef
       and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
  ),
  'все SECURITY DEFINER в public/app имеют пустой search_path'
);

rollback;
