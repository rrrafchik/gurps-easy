\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Черты','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as trait_character_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'trait_character_id',20,'Бюджет преимуществ','16161616-1616-4616-8616-161616161616');
select (public.save_campaign_trait_catalog_entry(
  :'campaign_id',null,'advantage','Ночное зрение','Видеть в темноте.','fixed',5,1,'Basic Set p. Vis'
)).id as advantage_id \gset
select (public.save_campaign_trait_catalog_entry(
  :'campaign_id',null,'disadvantage','Зависимость','Требует регулярного лечения.','per_level',2,3,'Campaign custom'
)).id as disadvantage_id \gset
select (public.save_campaign_trait_catalog_entry(
  :'campaign_id',null,'advantage','Магическая устойчивость','Дорогая черта для проверки бюджета.','fixed',50,1,'Campaign custom'
)).id as expensive_advantage_id \gset
select public.create_game_session(:'campaign_id','Сессия черт') as session_payload \gset
select (:'session_payload'::jsonb->>'id') as session_id \gset
select public.transition_game_session(:'session_id','start');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert(
  (select count(*) from public.list_campaign_trait_catalog(:'campaign_id'))=3,
  'campaign members can read the active trait catalog'
);
select tests.assert_raises(
  format('select public.save_campaign_trait_catalog_entry(%L,NULL,%L,%L,%L,%L,%s,%s,%L)',
    :'campaign_id','advantage','Игрокская черта','','fixed',1,1,'campaign custom'),
  '42501','players cannot manage the campaign trait catalog'
);
select tests.assert_raises(
  format('select public.adjust_character_trait(%L,%L,1,%L)',
    :'trait_character_id',:'expensive_advantage_id','abababab-abab-4bab-8bab-abababababab'),
  '22023','insufficient CP blocks an expensive advantage purchase'
);
select public.adjust_character_trait(:'trait_character_id',:'advantage_id',1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as advantage_purchase \gset
select tests.assert((:'advantage_purchase'::jsonb->>'cost')::integer=5,'fixed advantage purchase spends its catalog price');
select tests.assert((public.get_character_point_account(:'trait_character_id')->>'available')::integer=15,
  'advantage purchase reduces the shared CP balance');
select tests.assert(
  (public.adjust_character_trait(:'trait_character_id',:'advantage_id',1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'new_level')::integer=1,
  'idempotent retry does not buy the fixed advantage twice'
);
select tests.assert_raises(
  format('select public.adjust_character_trait(%L,%L,1,%L)',
    :'trait_character_id',:'advantage_id','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  '22023','fixed advantage cannot be purchased twice'
);
select public.adjust_character_trait(:'trait_character_id',:'advantage_id',-1,'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
select tests.assert((public.get_character_point_account(:'trait_character_id')->>'available')::integer=15,
  'removing an advantage does not refund spent CP');
select public.adjust_character_trait(:'trait_character_id',:'disadvantage_id',1,'dddddddd-dddd-4ddd-8ddd-dddddddddddd') as disadvantage_add \gset
select tests.assert((:'disadvantage_add'::jsonb->>'cost')::integer=0,
  'adding a disadvantage during play grants no CP');
select tests.assert((public.get_character_point_account(:'trait_character_id')->>'available')::integer=15,
  'adding a disadvantage leaves the CP balance unchanged');
select public.adjust_character_trait(:'trait_character_id',:'disadvantage_id',1,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
select tests.assert(
  (public.get_character_sheet(:'trait_character_id')->'data'#>>'{disadvantages,0,level}')::integer=2,
  'leveled disadvantage can be increased without CP credit'
);
select public.adjust_character_trait(:'trait_character_id',:'disadvantage_id',-1,'ffffffff-ffff-4fff-8fff-ffffffffffff') as buyoff \gset
select tests.assert((:'buyoff'::jsonb->>'cost')::integer=2,
  'buying off one disadvantage level costs its catalog price');
select tests.assert((public.get_character_point_account(:'trait_character_id')->>'available')::integer=13,
  'disadvantage buy-off spends CP instead of refunding it');
select tests.assert((public.get_character_point_account(:'trait_character_id')->>'spent')::integer=7,
  'advantage purchase and disadvantage buy-off remain in the immutable ledger');
select public.adjust_character_trait(:'trait_character_id',:'disadvantage_id',-1,'12121212-1212-4121-8121-121212121212');
select tests.assert(
  (public.get_character_sheet(:'trait_character_id')->'data'#>>'{disadvantages,0,level}')::integer=0,
  'buy-off can remove the final disadvantage level'
);
select tests.assert_raises(
  format('select public.adjust_character_trait(%L,%L,-1,%L)',
    :'trait_character_id',:'disadvantage_id','11111111-1111-4111-8111-111111111111'),
  '22023','disadvantage cannot be bought off below zero levels'
);
reset role;

-- Owner cannot forge catalog-backed progression metadata through direct REST updates.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
  format('update public.characters set data=jsonb_set(data,%L,%L::jsonb,true) where id=%L',
    '{advantages,0,level}','"99"',:'trait_character_id'),
  '42501','owner cannot directly patch a catalog-backed trait level'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert_raises(
  format('update public.characters set data=jsonb_set(data,%L,%L::jsonb,true) where id=%L',
    '{advantages,0,level}','"77"',:'trait_character_id'),
  '42501','GM cannot directly patch a catalog-backed trait and bypass CP accounting'
);
select tests.assert_raises(
  format('select public.save_campaign_trait_catalog_entry(%L,%L,%L,%L,%L,%L,%s,%s,%L)',
    :'campaign_id',:'advantage_id','advantage','Ночное зрение','Видеть в темноте.','fixed',6,1,'Basic Set'),
  '22023','GM cannot change a catalog price after a character has used the trait'
);
select tests.assert(
  jsonb_array_length(public.list_campaign_notifications(:'campaign_id'))=6,
  'GM receives notifications for purchases, decreases, additions and buy-offs'
);
select tests.assert(
  jsonb_array_length(public.list_session_events(:'session_id'))=6,
  'trait changes are recorded in the active session journal'
);
select public.transition_game_session(:'session_id','end');
reset role;

rollback;
