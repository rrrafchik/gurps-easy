-- GE-014 regression: obsolete generic advancement RPCs are removed.
begin;

select tests.assert(
  to_regprocedure('public.list_character_advancement_requests(uuid)') is null,
  'obsolete list_character_advancement_requests has been removed'
);
select tests.assert(
  to_regprocedure('public.request_character_advancement(uuid,text,integer,text)') is null,
  'obsolete request_character_advancement has been removed'
);
select tests.assert(
  to_regprocedure('public.review_character_advancement(uuid,boolean)') is null,
  'obsolete review_character_advancement has been removed'
);

rollback;
