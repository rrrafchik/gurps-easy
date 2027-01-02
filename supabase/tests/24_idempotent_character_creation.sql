\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;

select public.create_character_idempotent(
  :'campaign_id',
  '22222222-2222-2222-2222-222222222222',
  'Идempotency test',
  'Проверка повторов',
  '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"quirks":[],"perks":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
) as first_result \gset

select tests.assert((:'first_result'::jsonb->>'replayed')::boolean=false,'first character creation is not a replay');
select tests.assert(
  public.get_character_creation_result('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') = (:'first_result'::jsonb->>'character_id')::uuid,
  'actor can recover the committed character id'
);
select tests.assert(
  public.get_character_creation_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'operation_found' = 'true'
  and public.get_character_creation_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'character_exists' = 'true',
  'creation status identifies an existing committed character'
);

select public.create_character_idempotent(
  :'campaign_id',
  '22222222-2222-2222-2222-222222222222',
  'Идempotency test',
  'Проверка повторов',
  '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"quirks":[],"perks":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
) as retry_result \gset

select tests.assert((:'retry_result'::jsonb->>'replayed')::boolean=true,'same key and payload return the original character');
reset role;
select tests.assert(
  (select count(*) from public.characters where owner_id='22222222-2222-2222-2222-222222222222' and name='Идempotency test')=1,
  'idempotent retry inserts only one character'
);
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
  format('select public.create_character_idempotent(%L,%L,%L,%L,%L::jsonb,%L)',
    :'campaign_id','22222222-2222-2222-2222-222222222222','Other name','Проверка повторов',
    '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"quirks":[],"perks":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  '22023','same key with changed payload is rejected'
);

reset role;

-- Deleting the created character must leave an idempotency tombstone.
delete from public.characters
 where id = (:'first_result'::jsonb->>'character_id')::uuid;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.create_character_idempotent(
  :'campaign_id',
  '22222222-2222-2222-2222-222222222222',
  'Идempotency test',
  'Проверка повторов',
  '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"quirks":[],"perks":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
) as deleted_retry_result \gset
select tests.assert((:'deleted_retry_result'::jsonb->>'replayed')::boolean=true,
  'retry after character deletion does not create a replacement');
select tests.assert(
  (:'deleted_retry_result'::jsonb->>'character_id')::uuid = (:'first_result'::jsonb->>'character_id')::uuid,
  'retry after deletion preserves original character id tombstone'
);
reset role;
select tests.assert(
  not exists (select 1 from public.characters where id = (:'first_result'::jsonb->>'character_id')::uuid),
  'retry after deletion leaves the character deleted'
);
set local role authenticated;
select tests.assert(
  public.get_character_creation_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'operation_found' = 'true'
  and public.get_character_creation_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'character_exists' = 'false',
  'creation status distinguishes deleted character tombstone'
);
select tests.assert(
  public.get_character_creation_status('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') is null,
  'creation status returns no row for an unknown key'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
set local role authenticated;
select tests.assert(
  public.get_character_creation_result('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') is null
  and public.get_character_creation_status('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') is null,
  'another actor cannot discover character creation result or status'
);
reset role;

rollback;
