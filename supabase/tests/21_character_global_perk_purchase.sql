\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select tests.assert(
 exists(select 1 from pg_constraint where conrelid='public.character_point_ledger'::regclass
  and conname='character_point_ledger_category_check' and position('perks' in pg_get_constraintdef(oid))>0),
 'CP ledger category allows perks'
);
select tests.assert(
 position('entry_type' in pg_get_functiondef('public.purchase_character_global_perk(uuid,uuid,integer,uuid)'::regprocedure))>0
 and position('idempotency_key' in pg_get_functiondef('public.purchase_character_global_perk(uuid,uuid,integer,uuid)'::regprocedure))>0,
 'perk purchase RPC contains entry type and idempotency checks'
);

select tests.assert(
 position('where id=p_character_id and archived_at is null for update' in lower(pg_get_functiondef('public.purchase_character_global_perk(uuid,uuid,integer,uuid)'::regprocedure)))<
 position('select coalesce(sum(delta)' in lower(pg_get_functiondef('public.purchase_character_global_perk(uuid,uuid,integer,uuid)'::regprocedure))),
 'purchase locks the character row before reading the CP balance'
);

select tests.assert(
 position('where id=p_character_id and archived_at is null for update' in lower(pg_get_functiondef('public.purchase_character_global_perk(uuid,uuid,integer,uuid)'::regprocedure)))<
 position('Этот перк уже приобретён' in pg_get_functiondef('public.purchase_character_global_perk(uuid,uuid,integer,uuid)'::regprocedure)),
 'duplicate-perk check runs after acquiring the character lock'
);
select tests.assert(
 to_regclass('public.character_perk_write_permits') is not null
 and position('проверка стартового бюджета CP не реализована' in pg_get_functiondef('public.guard_character_perk_writes()'::regprocedure))>0,
 'protected perk write guard is installed and blocks unpaid initial perks'
);



-- End-to-end purchase contract on the CI PostgreSQL fixture.
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select (public.save_global_library_entry(
 null,'perk','Shtick · тест','','Покупка перка с диапазонной ценой.','','variable',null,1,
 '{"modifiable":false,"cost":{"type":"range","min":1,"max":3}}'::jsonb,
 array['test'],'Basic Set test','101','','',false
)).id as test_perk_id \gset
select (public.save_global_library_entry(
 null,'perk','Переплата · тест','','Проверка недостаточного баланса.','','fixed',2,1,
 '{"modifiable":false}'::jsonb,array['test'],'Basic Set test','101','','',false
)).id as expensive_perk_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Perk buyer','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"quirks":[],"perks":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb)
returning id as perk_character_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'perk_character_id',3,'Бюджет для покупки перка','20202020-2020-4020-8020-202020202020');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.purchase_character_global_perk(
 :'perk_character_id',:'test_perk_id'::uuid,2,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
) as perk_purchase \gset
select tests.assert((:'perk_purchase'::jsonb->>'cost')::integer=2,'range perk purchase charges selected CP');
select tests.assert_raises(
 format('select public.purchase_character_global_perk(%L,%L,4,%L)',
  :'perk_character_id',:'test_perk_id','dddddddd-dddd-4ddd-8ddd-dddddddddddd'),
 '22023','selected cost above the variable range is rejected'
);
select tests.assert_raises(
 format('select public.purchase_character_global_perk(%L,%L,1,%L)',
  :'perk_character_id',:'expensive_perk_id','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
 '22023','selected cost different from a fixed price is rejected'
);
select tests.assert((public.get_character_point_account(:'perk_character_id')->>'available')::integer=1,'perk purchase updates CP balance');
select tests.assert(jsonb_array_length(public.get_character_sheet(:'perk_character_id')->'data'->'perks')=1,'perk purchase writes exactly one character perk');
select tests.assert((public.get_character_sheet(:'perk_character_id')->'data'->'perks'->0->>'cost')::integer=2,'selected perk cost is persisted');

select public.purchase_character_global_perk(
 :'perk_character_id',:'test_perk_id'::uuid,2,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
) as perk_retry \gset
select tests.assert(:'perk_retry'::jsonb->>'available'='1','same idempotency key returns stored result without another spend');
select tests.assert((public.get_character_point_account(:'perk_character_id')->>'spent')::integer=2,'idempotent retry does not double-spend CP');
select tests.assert_raises(
 format('select public.purchase_character_global_perk(%L,%L,1,%L)',
  :'perk_character_id',:'test_perk_id','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 '22023','the same idempotency key cannot be reused with a different selected cost'
);
select tests.assert_raises(
 format('select public.purchase_character_global_perk(%L,%L,2,%L)',
  :'perk_character_id',:'test_perk_id','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
 '22023','a second purchase of the same perk is rejected'
);
select tests.assert_raises(
 format('select public.purchase_character_global_perk(%L,%L,2,%L)',
  :'perk_character_id',:'expensive_perk_id','cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
 '22023','purchase is rejected when the remaining CP balance is insufficient'
);
select tests.assert_raises(
 format('update public.characters set data=jsonb_set(data,''{perks}'',''[]''::jsonb,true) where id=%L',:'perk_character_id'),
 '42501','ordinary character update cannot remove a purchased perk'
);
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert_raises(
 format('select public.save_global_library_entry(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,false)',
  :'test_perk_id','perk','Shtick · тест','','Покупка перка с диапазонной ценой.','','variable',null,1,
  '{"modifiable":false,"cost":{"type":"range","min":2,"max":4}}'::jsonb,
  array['test'],'Basic Set test','101','',''),
 '22023','mechanical price range cannot change after a character purchases the referenced perk'
);
reset role;

reset role;

rollback;
