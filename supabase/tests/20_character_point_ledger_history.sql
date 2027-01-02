\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','11111111-1111-1111-1111-111111111111','История CP','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as ledger_character_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'ledger_character_id',20,'Награда за сессию','17171717-1717-4717-8717-171717171717');
reset role;

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
set local role authenticated;
select public.adjust_character_attribute(
  :'ledger_character_id','st',1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'ledger_character_id',5,'Бонус мастера','18181818-1818-4818-8818-181818181818');
reset role;

-- Give the test rows distinct timestamps because now() is transaction-stable.
update public.character_point_ledger set created_at='2026-12-30 10:00:00+00'
where character_id=:'ledger_character_id' and description='Награда за сессию';
update public.character_point_ledger set created_at='2026-12-30 11:00:00+00'
where character_id=:'ledger_character_id' and category='attributes';
update public.character_point_ledger set created_at='2026-12-30 12:00:00+00'
where character_id=:'ledger_character_id' and description='Бонус мастера';

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
set local role authenticated;
select tests.assert(
  jsonb_array_length(public.list_character_point_ledger(:'ledger_character_id'))=3,
  'character owner can read complete CP history'
);
select tests.assert(
  (public.list_character_point_ledger(:'ledger_character_id')->0->>'delta')::integer=5
  and (public.list_character_point_ledger(:'ledger_character_id')->1->>'delta')::integer=-10
  and (public.list_character_point_ledger(:'ledger_character_id')->2->>'delta')::integer=20,
  'CP history is ordered newest first and preserves awards and spending'
);
select tests.assert(
  jsonb_array_length(public.list_character_point_ledger(:'ledger_character_id',2))=2,
  'CP history limit is applied'
);
select tests.assert(
  not (public.list_character_point_ledger(:'ledger_character_id')->0 ? 'actor_id'),
  'CP history does not expose internal actor identifiers'
);
select tests.assert_raises(
  format('select public.list_character_point_ledger(%L,101)', :'ledger_character_id'),
  '22023','CP history rejects a limit above 100'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert(
  jsonb_array_length(public.list_character_point_ledger(:'ledger_character_id'))=3,
  'GM can read CP history for campaign characters'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
  format('select public.list_character_point_ledger(%L)', :'ledger_character_id'),
  '42501','another campaign member cannot read a character CP history'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
set local role authenticated;
select tests.assert(
  public.list_character_point_ledger(:'ledger_character_id') is null,
  'non-member cannot discover a character CP history'
);
reset role;

rollback;
