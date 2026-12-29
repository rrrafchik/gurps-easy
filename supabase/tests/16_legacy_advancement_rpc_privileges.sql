-- GE-014 regression: obsolete generic advancement RPCs are not client-callable.
begin;
set local role authenticated;

select tests.assert(
  not has_function_privilege('authenticated', 'public.list_character_advancement_requests(uuid)', 'EXECUTE'),
  'authenticated cannot execute obsolete list_character_advancement_requests'
);
select tests.assert(
  not has_function_privilege('authenticated', 'public.request_character_advancement(uuid,text,integer,text)', 'EXECUTE'),
  'authenticated cannot execute obsolete request_character_advancement'
);
select tests.assert(
  not has_function_privilege('authenticated', 'public.review_character_advancement(uuid,boolean)', 'EXECUTE'),
  'authenticated cannot execute obsolete review_character_advancement'
);

reset role;
rollback;
