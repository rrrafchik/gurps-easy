\set ON_ERROR_STOP on
begin;
\i fixtures.sql

-- GM grants CP and enables the notify-only policy (purchase remains immediate).
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.set_campaign_advancement_policy(
  :'campaign_id',
  '{"attributes":"approval","secondary":"approval","skills":"approval","advantages":"approval","disadvantages":"approval","abilities":"approval"}'::jsonb
);
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Покупатель','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as purchased_character_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'purchased_character_id',10,'Тестовый бюджет');
select public.create_game_session(:'campaign_id','Сессия для покупки') as session_payload \gset
select (:'session_payload'::jsonb->>'id') as session_id \gset
select public.transition_game_session(:'session_id','start');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.purchase_character_attribute(:'purchased_character_id','st','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select tests.assert(
  (public.purchase_character_attribute(:'purchased_character_id','st','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'new_value')::integer=11,
  'retry with the same idempotency key returns the original purchase result'
);
select tests.assert(
  (public.get_character_sheet(:'purchased_character_id')->'data'#>>'{attributes,st}')::integer=11,
  'policy approval applies +1 ST immediately without GM review'
);
select tests.assert_raises(
  format('select public.purchase_character_attribute(%L,%L,%L)', :'purchased_character_id','dx','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  '22023','an idempotency key cannot be reused for a different attribute'
);
select tests.assert(
  (public.get_character_point_account(:'purchased_character_id')->>'available')::integer=0,
  'ST purchase spends exactly 10 CP'
);
select tests.assert(
  (public.get_character_point_account(:'purchased_character_id')->>'spent')::integer=10,
  'one immutable ledger spend of 10 CP is recorded'
);
select tests.assert_raises(
  format('select public.purchase_character_attribute(%L,%L,%L)', :'purchased_character_id','st','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  '22023','second ST purchase is rejected when remaining balance is below 10 CP'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert(
  jsonb_array_length(public.list_session_events(:'session_id'))=1,
  'active session journal receives the purchase event'
);
select tests.assert(
  jsonb_array_length(public.list_campaign_notifications(:'campaign_id'))=1,
  'GM receives a persistent notification for policy approval purchase'
);
select (public.list_campaign_notifications(:'campaign_id')->0->>'id') as notification_id \gset
select tests.assert(
  public.mark_campaign_notification_read(:'notification_id'),
  'GM can mark their notification as read'
);
select tests.assert(
  (public.list_campaign_notifications(:'campaign_id')->0->>'read_at') is not null,
  'read state is persisted'
);
select public.award_character_points(:'purchased_character_id',20,'Дополнительный бюджет для DX');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.purchase_character_attribute(:'purchased_character_id','dx','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
select tests.assert(
  (public.get_character_sheet(:'purchased_character_id')->'data'#>>'{attributes,dx}')::integer=11,
  'DX purchase also applies immediately'
);
select tests.assert(
  (public.get_character_point_account(:'purchased_character_id')->>'available')::integer=0,
  'DX purchase spends exactly 20 CP'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.set_campaign_advancement_policy(
  :'campaign_id',
  '{"attributes":"disabled","secondary":"approval","skills":"approval","advantages":"approval","disadvantages":"approval","abilities":"approval"}'::jsonb
);
select public.transition_game_session(:'session_id','end');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
  format('select public.purchase_character_attribute(%L,%L,%L)', :'purchased_character_id','iq','dddddddd-dddd-4ddd-8ddd-dddddddddddd'),
  '42501','disabled policy rejects new attribute purchases'
);
select tests.assert(
  (public.get_character_sheet(:'purchased_character_id')->'data'#>>'{attributes,iq}')::integer=10,
  'disabled purchase leaves the attribute unchanged'
);
reset role;

-- Direct owner PATCH remains blocked; GM manual attribute edits remain allowed.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
  format('update public.characters set data=%L::jsonb where id=%L',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":15,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}', :'purchased_character_id'),
  '42501','owner cannot bypass the purchase RPC by directly patching ST'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
update public.characters
   set data='{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":12,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb
 where id=:'purchased_character_id';
select tests.assert(
  (public.get_character_sheet(:'purchased_character_id')->'data'#>>'{attributes,st}')::integer=12,
  'GM retains manual control of primary attributes'
);
reset role;

rollback;
