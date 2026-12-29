\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Навыковик','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[{"id":"skill-1","name":"Фехтование","notes":"","difficulty":"hard","attribute":"dx","points":0}],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as skill_character_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'skill_character_id',7,'Тестовый бюджет навыков');
select public.create_game_session(:'campaign_id','Сессия развития навыка') as session_payload \gset
select (:'session_payload'::jsonb->>'id') as session_id \gset
select public.transition_game_session(:'session_id','start');
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.adjust_character_skill(
  :'skill_character_id','skill-1',1,'hard','dx','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
) as first_level \gset
select tests.assert((:'first_level'::jsonb->>'cost')::integer=1,'first trained skill level costs 1 CP');
select tests.assert((:'first_level'::jsonb->>'new_level')::integer=7,'Hard skill at DX 10 starts at DX-3');
select tests.assert((public.get_character_point_account(:'skill_character_id')->>'available')::integer=6,
  'first skill level spends one CP immediately');
select tests.assert(
  (public.adjust_character_skill(:'skill_character_id','skill-1',1,'hard','dx',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'new_points')::integer=1,
  'retry with the same idempotency key does not apply skill purchase twice'
);
select public.adjust_character_skill(
  :'skill_character_id','skill-1',1,'hard','dx','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
) as second_level \gset
select tests.assert((:'second_level'::jsonb->>'cost')::integer=1,'second skill level costs one additional CP');
select tests.assert((:'second_level'::jsonb->>'new_level')::integer=8,'second Hard skill level is DX-2');
select public.adjust_character_skill(
  :'skill_character_id','skill-1',1,'hard','dx','cccccccc-cccc-4ccc-8ccc-cccccccccccc'
) as third_level \gset
select tests.assert((:'third_level'::jsonb->>'cost')::integer=2,'next skill level costs two additional CP');
select tests.assert((:'third_level'::jsonb->>'new_level')::integer=9,'third Hard skill level is DX-1');
select tests.assert((public.get_character_point_account(:'skill_character_id')->>'available')::integer=3,
  'skill purchases use the shared CP balance');
select tests.assert_raises(
  format('select public.adjust_character_skill(%L,%L,1,%L,%L,%L)',
    :'skill_character_id','skill-1','hard','dx','dddddddd-dddd-4ddd-8ddd-dddddddddddd'),
  '22023','insufficient CP blocks the next skill level'
);

select public.adjust_character_skill(
  :'skill_character_id','skill-1',-1,'hard','dx','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
) as lowered \gset
select tests.assert((:'lowered'::jsonb->>'new_points')::integer=2,'skill can be lowered by one level');
select tests.assert((:'lowered'::jsonb->>'new_level')::integer=8,'lowered skill level is recalculated');
select tests.assert((public.get_character_point_account(:'skill_character_id')->>'available')::integer=3,
  'lowering a skill does not refund CP');
select public.adjust_character_skill(
  :'skill_character_id','skill-1',1,'hard','dx','ffffffff-ffff-4fff-8fff-ffffffffffff'
) as repurchased \gset
select tests.assert((:'repurchased'::jsonb->>'cost')::integer=2,'repurchasing a lowered skill level costs CP again');
select tests.assert((public.get_character_point_account(:'skill_character_id')->>'spent')::integer=6,
  'the immutable CP ledger retains all skill spending after a decrease and repurchase');
reset role;

-- Owner may edit descriptive fields but cannot forge paid skill metadata.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
update public.characters
set data=jsonb_set(data,'{skills,0,notes}','"Запись о тренировках"'::jsonb,true)
where id=:'skill_character_id';
select tests.assert(
  public.get_character_sheet(:'skill_character_id')->'data'#>>'{skills,0,notes}'='Запись о тренировках',
  'owner may edit skill notes without changing purchased progression'
);
select tests.assert_raises(
  format('update public.characters set data=jsonb_set(data,%L,%L::jsonb,true) where id=%L',
    '{skills,0,points}','8',:'skill_character_id'),
  '42501','owner cannot directly patch purchased skill points'
);
reset role;

-- GM also uses CP awards instead of editing an existing skill level directly.
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert_raises(
  format('update public.characters set data=jsonb_set(data,%L,%L::jsonb,true) where id=%L',
    '{skills,0,points}','8',:'skill_character_id'),
  '42501','GM cannot bypass CP ledger with a direct skill edit'
);
select tests.assert(
  jsonb_array_length(public.list_campaign_notifications(:'campaign_id'))=5,
  'GM receives notifications for every skill increase and decrease'
);
select tests.assert(
  jsonb_array_length(public.list_session_events(:'session_id'))=5,
  'skill progression changes are recorded in the active session journal'
);
select public.transition_game_session(:'session_id','end');
reset role;

rollback;
