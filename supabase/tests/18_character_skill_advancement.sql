\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Навыковик','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[{"id":"skill-1","name":"Фехтование","notes":"","difficulty":"hard","attribute":"dx","points":0},{"id":"skill-2","name":"Наблюдательность","notes":"","difficulty":"average","attribute":"per","points":0}],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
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
select tests.assert((:'first_level'::jsonb->>'new_level')::integer=8,'Hard skill at DX 10 starts at DX-2');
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
select tests.assert((:'second_level'::jsonb->>'new_level')::integer=9,'second Hard skill level is DX-1');
select public.adjust_character_skill(
  :'skill_character_id','skill-1',1,'hard','dx','cccccccc-cccc-4ccc-8ccc-cccccccccccc'
) as third_level \gset
select tests.assert((:'third_level'::jsonb->>'cost')::integer=2,'next skill level costs two additional CP');
select tests.assert((:'third_level'::jsonb->>'new_level')::integer=10,'third Hard skill level is DX+0');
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
select tests.assert((:'lowered'::jsonb->>'new_level')::integer=9,'lowered skill level is recalculated');
select tests.assert((public.get_character_point_account(:'skill_character_id')->>'available')::integer=3,
  'lowering a skill does not refund CP');
select public.adjust_character_skill(
  :'skill_character_id','skill-1',1,'hard','dx','ffffffff-ffff-4fff-8fff-ffffffffffff'
) as repurchased \gset
select tests.assert((:'repurchased'::jsonb->>'cost')::integer=2,'repurchasing a lowered skill level costs CP again');
select tests.assert((public.get_character_point_account(:'skill_character_id')->>'spent')::integer=6,
  'the immutable CP ledger retains all skill spending after a decrease and repurchase');
select public.adjust_character_skill(
  :'skill_character_id','skill-2',1,'average','per','11111111-1111-4111-8111-111111111111'
) as per_skill \gset
select tests.assert((:'per_skill'::jsonb->>'new_level')::integer=9,
  'Per-based Average skill derives its base level from IQ/Per');
select tests.assert((public.get_character_point_account(:'skill_character_id')->>'available')::integer=0,
  'Per-based skill purchase uses the same CP account');
select public.adjust_character_skill(
  :'skill_character_id','skill-1',-1,'hard','dx','12121212-1212-4121-8121-121212121212'
);
select public.adjust_character_skill(
  :'skill_character_id','skill-1',-1,'hard','dx','13131313-1313-4131-8131-131313131313'
);
select public.adjust_character_skill(
  :'skill_character_id','skill-1',-1,'hard','dx','14141414-1414-4141-8141-141414141414'
);
select tests.assert((public.get_character_sheet(:'skill_character_id')->'data'#>>'{skills,0,points}')::integer=0,
  'lowering to zero keeps the skill entry');
select tests.assert((public.get_character_sheet(:'skill_character_id')->'data'#>>'{skills,0,progression_locked}')::boolean,
  'difficulty and controlling attribute remain locked after the last level is removed');
select tests.assert((public.get_character_point_account(:'skill_character_id')->>'available')::integer=0,
  'multiple decreases still do not refund CP');
reset role;

-- Owner may edit descriptive fields but cannot forge paid skill metadata.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
\set skill_data_json '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[{"id":"skill-1","name":"Фехтование","notes":"","difficulty":"hard","attribute":"dx","points":0,"progression_locked":true},{"id":"skill-2","name":"Наблюдательность","notes":"","difficulty":"average","attribute":"per","points":1,"progression_locked":true}],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'
select tests.assert(
  public.get_character_sheet(:'skill_character_id')->'data'->'skills' = :'skill_data_json'::jsonb->'skills',
  'test payload preserves all stored skill progression metadata'
);
select jsonb_pretty(public.get_character_sheet(:'skill_character_id')->'data'->'skills') as actual_skills;
select jsonb_pretty(:'skill_data_json'::jsonb->'skills') as expected_skills;
select (
  exists (
    select 1
    from jsonb_array_elements(public.get_character_sheet(:'skill_character_id')->'data'->'skills') as old_skill(value)
    join jsonb_array_elements(:'skill_data_json'::jsonb->'skills') as new_skill(value)
      on old_skill.value->>'id'=new_skill.value->>'id'
    where (
      coalesce(old_skill.value->'difficulty','null'::jsonb) is distinct from coalesce(new_skill.value->'difficulty','null'::jsonb)
      or coalesce(old_skill.value->'attribute','null'::jsonb) is distinct from coalesce(new_skill.value->'attribute','null'::jsonb)
      or coalesce(old_skill.value->'points','0'::jsonb) is distinct from coalesce(new_skill.value->'points','0'::jsonb)
      or coalesce(old_skill.value->'progression_locked','false'::jsonb) is distinct from coalesce(new_skill.value->'progression_locked','false'::jsonb)
    ) and (
      coalesce(old_skill.value->'points','0'::jsonb)<>'0'::jsonb
      or coalesce(new_skill.value->'points','0'::jsonb)<>'0'::jsonb
      or coalesce(old_skill.value->'progression_locked','false'::jsonb)='true'::jsonb
      or coalesce(new_skill.value->'progression_locked','false'::jsonb)='true'::jsonb
    )
  )
  or exists (
    select 1 from jsonb_array_elements(:'skill_data_json'::jsonb->'skills') as new_skill(value)
    where coalesce(new_skill.value->'points','0'::jsonb)<>'0'::jsonb
      and not exists (
        select 1 from jsonb_array_elements(public.get_character_sheet(:'skill_character_id')->'data'->'skills') as old_skill(value)
        where old_skill.value->>'id'=new_skill.value->>'id'
      )
  )
) as progression_changed;

update public.characters
set data=jsonb_set(:'skill_data_json'::jsonb,
  '{skills,0,notes}','"Запись о тренировках"'::jsonb,true)
where id=:'skill_character_id';
select tests.assert(
  public.get_character_sheet(:'skill_character_id')->'data'#>>'{skills,0,notes}'='Запись о тренировках',
  'owner may edit skill notes without changing purchased progression'
);
select tests.assert_raises(
  format('update public.characters set data=jsonb_set(%L::jsonb,%L,%L::jsonb,true) where id=%L',
    :'skill_data_json','{skills,0,points}','8',:'skill_character_id'),
  '42501','owner cannot directly patch purchased skill points'
);
select tests.assert_raises(
  format('update public.characters set data=jsonb_set(%L::jsonb,%L,%L::jsonb,true) where id=%L',
    :'skill_data_json','{skills,0,difficulty}','"easy"',:'skill_character_id'),
  '42501','owner cannot change skill difficulty even after lowering to zero'
);
reset role;

-- GM also uses CP awards instead of editing an existing skill level directly.
select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert_raises(
  format('update public.characters set data=jsonb_set(%L::jsonb,%L,%L::jsonb,true) where id=%L',
    :'skill_data_json','{skills,0,points}','8',:'skill_character_id'),
  '42501','GM cannot bypass CP ledger with a direct skill edit'
);
select tests.assert(
  jsonb_array_length(public.list_campaign_notifications(:'campaign_id'))=9,
  'GM receives notifications for every skill increase and decrease'
);
select tests.assert(
  jsonb_array_length(public.list_session_events(:'session_id'))=9,
  'skill progression changes are recorded in the active session journal'
);
select public.transition_game_session(:'session_id','end');
reset role;

rollback;
