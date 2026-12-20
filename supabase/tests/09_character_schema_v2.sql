\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);

insert into public.characters (campaign_id, owner_id, name, concept, data)
values (
  :'campaign_id', '11111111-1111-1111-1111-111111111111', 'Schema v2', '',
  '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[{"id":"s1","name":"Фехтование","notes":""}],"advantages":[],"disadvantages":[],"equipment":[{"id":"w1","name":"Рапира","kind":"weapon","notes":""}],"combat":{"quick_access":{"skills":["s1"],"weapons":["w1"]}},"notes":""}'::jsonb
);

select tests.assert_raises(
  $sql$insert into public.characters (campaign_id, owner_id, name, data) values ((select id from public.campaigns where owner_id = '11111111-1111-1111-1111-111111111111' order by created_at desc limit 1), '11111111-1111-1111-1111-111111111111', 'Dangling skill', '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"skills":["missing"],"weapons":[]}},"notes":""}'::jsonb)$sql$,
  '23514', 'v2 rejects a dangling skill reference'
);

select tests.assert_raises(
  $sql$insert into public.characters (campaign_id, owner_id, name, data) values ((select id from public.campaigns where owner_id = '11111111-1111-1111-1111-111111111111' order by created_at desc limit 1), '11111111-1111-1111-1111-111111111111', 'Non-weapon reference', '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[{"id":"e1","name":"Факел","kind":"item","notes":""}],"combat":{"quick_access":{"skills":[],"weapons":["e1"]}},"notes":""}'::jsonb)$sql$,
  '23514', 'v2 only permits weapon references to weapons'
);

select tests.assert_raises(
  $sql$insert into public.characters (campaign_id, owner_id, name, data) values ((select id from public.campaigns where owner_id = '11111111-1111-1111-1111-111111111111' order by created_at desc limit 1), '11111111-1111-1111-1111-111111111111', 'Missing kind', '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[],"advantages":[],"disadvantages":[],"equipment":[{"id":"e1","name":"Факел","notes":""}],"combat":{"quick_access":{"skills":[],"weapons":[]}},"notes":""}'::jsonb)$sql$,
  '23514', 'v2 equipment requires an explicit kind'
);

select tests.assert_raises(
  $sql$insert into public.characters (campaign_id, owner_id, name, data) values ((select id from public.campaigns where owner_id = '11111111-1111-1111-1111-111111111111' order by created_at desc limit 1), '11111111-1111-1111-1111-111111111111', 'Duplicate quick link', '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"skills":[{"id":"s1","name":"Фехтование","notes":""}],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"skills":["s1","s1"],"weapons":[]}},"notes":""}'::jsonb)$sql$,
  '23514', 'v2 rejects duplicate quick access references'
);

rollback;

