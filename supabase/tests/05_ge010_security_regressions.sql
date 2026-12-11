\set ON_ERROR_STOP on
begin;

-- GE-010 fixtures. Run after bootstrap.sql and migrations 0001–0007.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001', 'ge010-owner@example.invalid'),
  ('00000000-0000-0000-0000-000000000002', 'ge010-gm@example.invalid'),
  ('00000000-0000-0000-0000-000000000003', 'ge010-player@example.invalid'),
  ('00000000-0000-0000-0000-000000000004', 'ge010-outsider@example.invalid');

insert into public.campaigns (id, owner_id, title, status)
values ('10000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000001',
        'GE-010 security regression', 'active');

insert into public.campaign_members (campaign_id, user_id, role)
values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'owner'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'gm'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'player');

insert into public.campaign_settings (campaign_id)
values ('10000000-0000-0000-0000-000000000001');

insert into public.campaign_invitations
  (id, campaign_id, created_by, role, token_hash, expires_at, max_uses)
values
  ('20000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000001',
   'player', public.hash_invitation_code('GE010-EXISTING'),
   now() + interval '7 days', 1);

-- 1. Неавторизованный пользователь не может различить существующее
--    приглашение и случайный UUID по SQLSTATE или тексту ошибки.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}', true);

do $$
declare
  v_state_existing text;
  v_state_missing text;
  v_message_existing text;
  v_message_missing text;
begin
  begin
    perform public.revoke_campaign_invitation('20000000-0000-0000-0000-000000000001');
  exception when others then
    v_state_existing := sqlstate;
    v_message_existing := sqlerrm;
  end;

  begin
    perform public.revoke_campaign_invitation('20000000-0000-0000-0000-000000000099');
  exception when others then
    v_state_missing := sqlstate;
    v_message_missing := sqlerrm;
  end;

  perform tests.assert(
    v_state_existing = '42501'
    and v_state_missing = '42501'
    and v_message_existing = v_message_missing,
    'revoke_campaign_invitation скрывает наличие приглашения от неавторизованного пользователя'
  );
end
$$;

-- 2. Пользователь без прав не может различить существующего участника
--    и отсутствующий user_id.
do $$
declare
  v_state_existing text;
  v_state_missing text;
  v_message_existing text;
  v_message_missing text;
begin
  begin
    perform public.remove_campaign_member(
      '10000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000003');
  exception when others then
    v_state_existing := sqlstate;
    v_message_existing := sqlerrm;
  end;

  begin
    perform public.remove_campaign_member(
      '10000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000099');
  exception when others then
    v_state_missing := sqlstate;
    v_message_missing := sqlerrm;
  end;

  perform tests.assert(
    v_state_existing = '42501'
    and v_state_missing = '42501'
    and v_message_existing = v_message_missing,
    'remove_campaign_member проверяет полномочия до раскрытия членства'
  );
end
$$;

-- 3. GM может удалять игроков, но не GM. Для GM несуществующая цель
--    и цель с ролью GM дают одинаковый отказ.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}', true);

do $$
declare
  v_state_gm text;
  v_state_missing text;
  v_message_gm text;
  v_message_missing text;
begin
  begin
    perform public.remove_campaign_member(
      '10000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000002');
  exception when others then
    v_state_gm := sqlstate;
    v_message_gm := sqlerrm;
  end;

  begin
    perform public.remove_campaign_member(
      '10000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000099');
  exception when others then
    v_state_missing := sqlstate;
    v_message_missing := sqlerrm;
  end;

  perform tests.assert(
    v_state_gm = '42501'
    and v_state_missing = '42501'
    and v_message_gm = v_message_missing,
    'GM не получает оракул по существованию цели с недопустимой ролью'
  );
end
$$;

-- 4. Владелец получает ожидаемый P0002 для действительно отсутствующей цели.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select tests.assert_raises(
  $$select public.remove_campaign_member(
      '10000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000099')$$,
  'P0002',
  'владелец получает not-found для отсутствующего участника'
);

-- 5. Валидация max_uses и expires_in; явный NULL сохраняет defaults.
select tests.assert_raises(
  $$select * from public.create_campaign_invitation(
      '10000000-0000-0000-0000-000000000001',
      'player', interval '7 days', 0)$$,
  '22023',
  'max_uses=0 отклоняется как invalid_parameter_value'
);

select tests.assert_raises(
  $$select * from public.create_campaign_invitation(
      '10000000-0000-0000-0000-000000000001',
      'player', interval '7 days', 1001)$$,
  '22023',
  'max_uses=1001 отклоняется'
);

select tests.assert_raises(
  $$select * from public.create_campaign_invitation(
      '10000000-0000-0000-0000-000000000001',
      'player', interval '0 seconds', 1)$$,
  '22023',
  'нулевой срок действия отклоняется'
);

select tests.assert_raises(
  $$select * from public.create_campaign_invitation(
      '10000000-0000-0000-0000-000000000001',
      'player', interval '-1 second', 1)$$,
  '22023',
  'отрицательный срок действия отклоняется'
);

select tests.assert_raises(
  $$select * from public.create_campaign_invitation(
      '10000000-0000-0000-0000-000000000001',
      'owner', interval '7 days', 1)$$,
  '22023',
  'приглашение с ролью owner отклоняется'
);

do $$
declare
  v_created record;
  v_uses integer;
begin
  select * into v_created
    from public.create_campaign_invitation(
      '10000000-0000-0000-0000-000000000001',
      'player', null, null);

  select max_uses into v_uses
    from public.campaign_invitations
   where id = v_created.invitation_id;

  perform tests.assert(v_uses = 1,
    'NULL max_uses сохраняет default 1');
  perform tests.assert(
    v_created.expires_at between now() + interval '6 days 23 hours'
                              and now() + interval '7 days 1 hour',
    'NULL expires_in сохраняет default 7 days'
  );
end
$$;

-- 6. Клиент не может вставлять/обновлять серверные метаданные профиля
--    и подделывать campaign_settings.updated_by.
select tests.assert(
  not has_column_privilege('authenticated', 'public.profiles', 'created_at', 'insert')
  and not has_column_privilege('authenticated', 'public.profiles', 'updated_at', 'insert'),
  'authenticated не имеет INSERT на created_at/updated_at профиля'
);

select tests.assert(
  has_column_privilege('authenticated', 'public.profiles', 'display_name', 'insert'),
  'authenticated сохраняет INSERT разрешённых полей профиля'
);

select tests.assert(
  not has_column_privilege('authenticated', 'public.campaign_settings', 'updated_by', 'update')
  and has_column_privilege('authenticated', 'public.campaign_settings', 'settings', 'update'),
  'authenticated может менять settings, но не updated_by'
);

update public.campaign_settings
   set settings = '{"ge010_test":true}'::jsonb
 where campaign_id = '10000000-0000-0000-0000-000000000001';

select tests.assert(
  (select updated_by = '00000000-0000-0000-0000-000000000001'
     from public.campaign_settings
    where campaign_id = '10000000-0000-0000-0000-000000000001'),
  'триггер сам выставляет campaign_settings.updated_by из auth.uid()'
);

rollback;
