\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select (public.save_global_library_entry(
 null,'advantage','Тестовое преимущество','','Тест','','fixed',5,1,'{}','{}','Тестовый источник','','','',false
)).id as advantage_id \gset
select (public.save_global_library_entry(
 null,'disadvantage','Тестовый недостаток','','Тест','','fixed',-3,1,'{}','{}','Тестовый источник','','','',false
)).id as disadvantage_id \gset
reset role;

-- Player character is created with the fixture campaign.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
select :'campaign_id','22222222-2222-2222-2222-222222222222','Global trait buyer','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb
returning id as global_trait_character_id \gset
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'global_trait_character_id',10,'Тестовый бюджет','15151515-1515-4515-8515-151515151515');
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.adjust_character_global_trait(:'global_trait_character_id', :'advantage_id'::uuid,1,
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') as advantage_purchase \gset
select tests.assert((:'advantage_purchase'::jsonb->>'cost')::integer=5,'global advantage purchase uses library CP cost');
select tests.assert((public.get_character_point_account(:'global_trait_character_id')->>'spent')::integer=5,
 'global advantage purchase spends CP once');
select tests.assert((public.get_character_sheet(:'global_trait_character_id')->'data'->'advantages'->0->>'library_entry_id')= :'advantage_id',
 'global library ID is persisted in the character sheet');
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.save_global_library_entry(
 :'advantage_id'::uuid,'advantage','Тестовое преимущество','','Тест','','fixed',5,1,'{}','{}','Тестовый источник','','','',true
);
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
 format('select public.adjust_character_global_trait(%L,%L,1,%L)',
  :'global_trait_character_id',:'advantage_id','abababab-abab-4bab-8bab-abababababab'),
 '22023','archived advantage cannot be newly acquired'
);
select public.adjust_character_global_trait(:'global_trait_character_id',:'advantage_id'::uuid,-1,
 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
select tests.assert((public.get_character_point_account(:'global_trait_character_id')->>'spent')::integer=5,
 'archived advantage can still be removed without CP refund');
select tests.assert((public.get_character_point_account(:'global_trait_character_id')->>'spent')::integer=5,
 'removing an advantage does not refund previously spent CP');
reset role;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert_raises(
 format('select public.save_global_library_entry(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,false)',
  :'advantage_id','advantage','Тестовое преимущество','','Тест','','fixed',6,1,'{}'::jsonb,
  array['test'],'Тестовый источник','','',''),
 '22023','mechanics stay immutable after a character removes the referenced trait'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;

select public.adjust_character_global_trait(:'global_trait_character_id',:'disadvantage_id'::uuid,1,
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
select tests.assert((public.get_character_point_account(:'global_trait_character_id')->>'spent')::integer=5,
 'taking a disadvantage does not grant automatic CP');
select tests.assert((public.get_character_sheet(:'global_trait_character_id')->'data'->'disadvantages'->0->>'points')::integer=-3,
 'global disadvantage stores negative character points');
select public.adjust_character_global_trait(:'global_trait_character_id',:'disadvantage_id'::uuid,-1,
 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
select tests.assert((public.get_character_point_account(:'global_trait_character_id')->>'spent')::integer=8,
 'buying off a disadvantage costs CP without refunds');
reset role;

rollback;
