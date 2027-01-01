\set ON_ERROR_STOP on
begin;
\i fixtures.sql

-- GM creates the canonical test disadvantage and funds the player's CP account.
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select (public.save_global_library_entry(
 null,'disadvantage','Buy-off sign regression','','Test','','fixed',-3,1,
 '{"kind":"mental"}','{}','Test fixture','','','',false
)).id as disadvantage_id \gset
reset role;

-- Create a player character in the fixture campaign.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
select :'campaign_id','22222222-2222-2222-2222-222222222222','Buy-off regression','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb
returning id as test_character_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'test_character_id',10,'Buy-off regression budget',
 '15151515-1515-4515-8515-151515151515');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;

-- Taking a disadvantage does not award CP; its stored point value remains negative.
select public.adjust_character_global_trait(:'test_character_id',:'disadvantage_id'::uuid,1,
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
select tests.assert(
 (public.get_character_sheet(:'test_character_id')->'data'->'disadvantages'->0->>'points')::integer=-3,
 'disadvantage keeps its negative CP value on the character sheet'
);
select tests.assert(
 (public.get_character_point_account(:'test_character_id')->>'available')::integer=10,
 'taking a disadvantage does not grant or spend CP automatically'
);

-- Buying it off costs the absolute value: -3 CP, not +3 CP.
select public.adjust_character_global_trait(:'test_character_id',:'disadvantage_id'::uuid,-1,
 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') as buyoff_result \gset
select tests.assert((:'buyoff_result'::jsonb->>'cost')::integer=3,
 'buy-off reports positive cost magnitude');
select tests.assert((:'buyoff_result'::jsonb->>'refunded')::integer=0,
 'buy-off does not refund CP');
select tests.assert((:'buyoff_result'::jsonb->>'available')::integer=7,
 'buy-off reduces available CP by three');
select tests.assert(
 (public.get_character_point_account(:'test_character_id')->>'available')::integer=7,
 'CP account reflects the buy-off spend'
);
-- Ledger is intentionally not directly readable by authenticated users.
-- Inspect it as the privileged test role, matching the production access boundary.
reset role;
set local role service_role;
select tests.assert(
 (select coalesce(sum(delta),0) from public.character_point_ledger
  where character_id=:'test_character_id' and category='disadvantages')=-3,
 'buy-off ledger delta is negative three'
);
reset role;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert(
 (public.get_character_sheet(:'test_character_id')->'data'->'disadvantages'->0->>'level')::integer=0,
 'bought-off disadvantage remains as a zero-level historical reference'
);
select tests.assert(
 (public.get_character_sheet(:'test_character_id')->'data'->'disadvantages'->0->>'points')::integer=0,
 'bought-off disadvantage has zero point value'
);

-- Idempotent retry returns the original result and does not add another ledger row.
select public.adjust_character_global_trait(:'test_character_id',:'disadvantage_id'::uuid,-1,
 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') as repeated_result \gset
select tests.assert(:'repeated_result'::jsonb=:'buyoff_result'::jsonb,
 'repeating the same buy-off key returns the original result');
reset role;
set local role service_role;
select tests.assert(
 (select count(*) from public.character_point_ledger
  where character_id=:'test_character_id' and category='disadvantages')=1,
 'idempotent retry does not duplicate the buy-off ledger entry'
);

reset role;
rollback;
