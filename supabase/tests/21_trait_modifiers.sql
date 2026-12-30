\set ON_ERROR_STOP on
begin;
\i fixtures.sql

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
insert into public.characters(campaign_id,owner_id,name,concept,data)
values(:'campaign_id','22222222-2222-2222-2222-222222222222','Модифицированная черта','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}')
returning id as modifier_character_id \gset
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select public.award_character_points(:'modifier_character_id',30,'Бюджет модифицированных преимуществ');
select (public.save_campaign_trait_catalog_entry_v2(
  :'campaign_id',null,'advantage','Усиленная черта','Проверка расчёта модификаторов.','per_level',5,3,'Basic Set p. 101',
  jsonb_build_array(
    jsonb_build_object('id','11111111-1111-4111-8111-111111111111','name','Усиление','kind','enhancement','percent',50,'source','Basic Set p. 101'),
    jsonb_build_object('id','22222222-2222-4222-8222-222222222222','name','Ограничение','kind','limitation','percent',-25,'source','Basic Set p. 101')
  )
)).id as modified_advantage_id \gset
select (public.save_campaign_trait_catalog_entry_v3(
  :'campaign_id',null,'advantage','Предпосылка','Базовая черта.','fixed',5,1,'Campaign custom',
  '[]'::jsonb,'[]'::jsonb,'{}'::uuid[]
)).id as prerequisite_trait_id \gset
select (public.save_campaign_trait_catalog_entry_v3(
  :'campaign_id',null,'advantage','Зависимая черта','Требует предпосылку.','fixed',5,1,'Campaign custom',
  '[]'::jsonb,jsonb_build_array(jsonb_build_object('trait_id',:'prerequisite_trait_id','min_level',1)),'{}'::uuid[]
)).id as dependent_trait_id \gset
select (public.save_campaign_trait_catalog_entry_v3(
  :'campaign_id',null,'advantage','Несовместимая черта','Не может сочетаться с предпосылкой.','fixed',5,1,'Campaign custom',
  '[]'::jsonb,'[]'::jsonb,array[:'prerequisite_trait_id'::uuid]
)).id as incompatible_trait_id \gset
select tests.assert_raises(
  format('select public.save_campaign_trait_catalog_entry_v3(%L,%L,%L,%L,%L,%L,%s,%s,%L,%L::jsonb,%L::jsonb,%L::uuid[])',
    :'campaign_id',:'dependent_trait_id','advantage','Зависимая черта','Требует предпосылку.','fixed',5,1,'Campaign custom',
    '[]','[{"trait_id":"' || :'prerequisite_trait_id' || '","min_level":2}]','{}'),
  '22023','prerequisite level cannot exceed the referenced trait maximum'
);
select tests.assert_raises(
  format('select public.save_campaign_trait_catalog_entry_v3(%L,%L,%L,%L,%L,%L,%s,%s,%L,%L::jsonb,%L::jsonb,%L::uuid[])',
    :'campaign_id',:'prerequisite_trait_id','advantage','Предпосылка','Базовая черта.','fixed',5,1,'Campaign custom',
    '[]','[{"trait_id":"' || :'dependent_trait_id' || '","min_level":1}]','{}'),
  '22023','cyclic trait prerequisites are rejected'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select tests.assert_raises(
  format('select public.save_campaign_trait_catalog_entry_v2(%L,NULL,%L,%L,%L,%L,%s,%s,%L,%L::jsonb)',
    :'campaign_id','advantage','Сильное ограничение','Проверка','fixed',5,1,'Campaign custom',
    '[{"id":"33333333-3333-4333-8333-333333333333","name":"A","kind":"limitation","percent":-50},{"id":"44444444-4444-4444-8444-444444444444","name":"B","kind":"limitation","percent":-40}]'),
  '42501','players cannot create or edit modifier catalog entries'
);
select tests.assert_raises(
  format('select public.adjust_character_trait_v2(%L,%L,1,%L::uuid[],%L)',
    :'modifier_character_id',:'modified_advantage_id',
    '{"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}','abababab-abab-4bab-8bab-abababababab'),
  '22023','players cannot select modifier IDs not present in the campaign catalog'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert_raises(
  format('select public.save_campaign_trait_catalog_entry_v2(%L,NULL,%L,%L,%L,%L,%s,%s,%L,%L::jsonb)',
    :'campaign_id','advantage','Сильное ограничение','Проверка','fixed',5,1,'Campaign custom',
    '[{"id":"33333333-3333-4333-8333-333333333333","name":"A","kind":"limitation","percent":-50},{"id":"44444444-4444-4444-8444-444444444444","name":"B","kind":"limitation","percent":-40}]'),
  '22023','combined limitations below -80 percent are rejected'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
set local role authenticated;
select public.adjust_character_trait_v2(
  :'modifier_character_id',:'modified_advantage_id',1,
  array['11111111-1111-4111-8111-111111111111'::uuid,'22222222-2222-4222-8222-222222222222'::uuid],
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
) as modified_purchase \gset
select tests.assert((:'modified_purchase'::jsonb->>'cost')::integer=7,
  'first level costs ceil(5 CP × 125%) = 7 CP');
select tests.assert((:'modified_purchase'::jsonb->>'final_cost')::integer=7,
  'stored final trait cost includes the selected net modifier');
select tests.assert((:'modified_purchase'::jsonb->>'net_modifier_percent')::integer=25,
  'enhancements and limitations are summed into the net modifier');
select tests.assert(
  (public.get_character_sheet(:'modifier_character_id')->'data'#>>'{advantages,0,points}')::integer=7,
  'character point total stores modified advantage cost'
);
select tests.assert(
  (public.adjust_character_trait_v2(
    :'modifier_character_id',:'modified_advantage_id',1,
    array['22222222-2222-4222-8222-222222222222'::uuid,'11111111-1111-4111-8111-111111111111'::uuid],
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')->>'cost')::integer=7,
  'idempotent retry with the same modifiers does not spend CP again'
);
select tests.assert_raises(
  format('select public.adjust_character_trait_v2(%L,%L,1,%L::uuid[],%L)',
    :'modifier_character_id',:'modified_advantage_id','{}','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  '22023','modifier selection cannot change after first purchase'
);
select tests.assert_raises(
  format('select public.adjust_character_trait(%L,%L,1,%L)',
    :'modifier_character_id',:'modified_advantage_id','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
  '22023','legacy RPC cannot bypass the saved modifier selection'
);
select public.adjust_character_trait_v2(
  :'modifier_character_id',:'modified_advantage_id',1,
  array['11111111-1111-4111-8111-111111111111'::uuid,'22222222-2222-4222-8222-222222222222'::uuid],
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
) as second_level \gset
select tests.assert((:'second_level'::jsonb->>'cost')::integer=6,
  'second level charges only the difference between rounded total costs (13 - 7)');
select tests.assert((:'second_level'::jsonb->>'final_cost')::integer=13,
  'two levels store the rounded total modified cost');
select public.adjust_character_trait_v2(
  :'modifier_character_id',:'modified_advantage_id',-1,
  array['11111111-1111-4111-8111-111111111111'::uuid,'22222222-2222-4222-8222-222222222222'::uuid],
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
);
select tests.assert((public.get_character_point_account(:'modifier_character_id')->>'available')::integer=17,
  'decreasing a modified advantage level does not refund CP');
select tests.assert(
  jsonb_array_length(public.list_character_trait_history(:'modifier_character_id',100))=3,
  'persistent history records purchase, level increase and no-refund decrease exactly once'
);
select tests.assert(
  jsonb_array_length(public.list_character_trait_history(:'modifier_character_id',1))=1,
  'trait history RPC respects the requested page limit'
);
select tests.assert_raises(
  format('select public.list_character_trait_history(%L,0)', :'modifier_character_id'),
  '22023','trait history rejects an invalid limit'
);
select tests.assert_raises(
  format('select public.adjust_character_trait_v2(%L,%L,1,%L::uuid[],%L)',
    :'modifier_character_id',:'dependent_trait_id','{}','11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  '23514','a trait cannot be purchased before its prerequisite is active'
);
select public.adjust_character_trait_v2(
  :'modifier_character_id',:'prerequisite_trait_id',1,'{}'::uuid[],'22222222-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);
select public.adjust_character_trait_v2(
  :'modifier_character_id',:'dependent_trait_id',1,'{}'::uuid[],'33333333-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);
select tests.assert_raises(
  format('select public.adjust_character_trait_v2(%L,%L,1,%L::uuid[],%L)',
    :'modifier_character_id',:'incompatible_trait_id','{}','44444444-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  '23514','incompatible traits cannot be active on the same character'
);
select tests.assert_raises(
  format('select public.adjust_character_trait_v2(%L,%L,-1,%L::uuid[],%L)',
    :'modifier_character_id',:'prerequisite_trait_id','{}','55555555-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  '23514','a prerequisite cannot be removed while an active trait depends on it'
);
select public.adjust_character_trait_v2(
  :'modifier_character_id',:'dependent_trait_id',-1,'{}'::uuid[],'66666666-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);
select public.adjust_character_trait_v2(
  :'modifier_character_id',:'prerequisite_trait_id',-1,'{}'::uuid[],'77777777-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
set local role authenticated;
select tests.assert_raises(
  format('select public.save_campaign_trait_catalog_entry_v2(%L,%L,%L,%L,%L,%L,%s,%s,%L,%L::jsonb)',
    :'campaign_id',:'modified_advantage_id','advantage','Усиленная черта','Изменённый набор.','per_level',5,3,'Basic Set p. 101','[]'),
  '22023','modifier catalog cannot change after a character has used the trait'
);
select tests.assert(has_function_privilege('authenticated','public.adjust_character_trait(uuid,uuid,integer,uuid)','EXECUTE'),
  'legacy no-modifier RPC remains available through safe compatibility wrapper');
select tests.assert(
  jsonb_array_length(public.list_character_trait_history(:'modifier_character_id',100))=7,
  'GM can read the complete persistent character trait history'
);
reset role;

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
set local role authenticated;
select tests.assert(
  public.list_character_trait_history(:'modifier_character_id',100) is null,
  'non-member cannot read character trait history'
);
reset role;

rollback;
