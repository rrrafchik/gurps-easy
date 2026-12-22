\set ON_ERROR_STOP on
begin;
\i fixtures.sql
\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'

select tests.assert(
 not has_table_privilege('authenticated','public.campaign_materials','select')
 and not has_table_privilege('authenticated','public.campaign_materials','insert')
 and not has_table_privilege('authenticated','public.campaign_materials','update'),
 'материалы доступны только через проверенные RPC'
);

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
select (public.save_campaign_material(:'campaign_id',null,'npc','Барон',
 '{"name":"Барон","description":"Хозяин замка","gm_notes":"Он вампир","stats":{"st":15},"secrets":"Боится огня"}')->>'id')::uuid as npc_id \gset
select (public.save_campaign_material(:'campaign_id',null,'location','Старый замок',
 '{"name":"Старый замок","description":"Заброшенная крепость","gm_notes":"Подвал населён упырями"}')->>'id')::uuid as location_id \gset
select (public.save_campaign_material(:'campaign_id',null,'note','Зацепки',
 '{"category":"сюжет","body":"Найти ключ","gm_notes":"Ключ у трактирщика"}')->>'id')::uuid as note_id \gset
select tests.assert(
 jsonb_array_length(public.list_campaign_materials(:'campaign_id'))=3,
 'GM видит все созданные материалы'
);
select public.set_campaign_material_visibility(:'campaign_id',:'npc_id',true,array['name','description']);
select public.set_campaign_material_visibility(:'campaign_id',:'location_id',false,array['name']);
select tests.assert_raises(
 format('select public.set_campaign_material_visibility(%L,%L,true,%L::text[])', :'campaign_id', :'npc_id', '{gm_notes}'),
 '22023','GM не может открыть GM-only поля'
);
reset role;

select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert(
 jsonb_array_length(public.list_campaign_materials(:'campaign_id'))=1,
 'игрок видит только опубликованный материал'
);
select tests.assert(
 public.list_campaign_materials(:'campaign_id')->0->'payload' = '{"name":"Барон","description":"Хозяин замка"}'::jsonb,
 'player projection содержит только явно разрешённые поля, без скрытых секретов/статов/заметок'
);
select tests.assert(
 public.save_campaign_material(:'campaign_id',null,'note','Чужая заметка','{}') is null,
 'placeholder'
);
reset role;

select set_config('request.jwt.claims', :'stranger', true);
set local role authenticated;
select tests.assert(public.list_campaign_materials(:'campaign_id') is null,
 'посторонний не получает материалы кампании');
select tests.assert_raises(
 format('select public.save_campaign_material(%L,null,%L,%L,%L::jsonb)', :'campaign_id','note','Взлом','{}'),
 '42501','посторонний не создаёт материалы'
);
reset role;

select set_config('request.jwt.claims', :'owner', true);
set local role authenticated;
select public.archive_campaign_material(:'campaign_id',:'npc_id');
reset role;
select set_config('request.jwt.claims', :'player', true);
set local role authenticated;
select tests.assert(jsonb_array_length(public.list_campaign_materials(:'campaign_id'))=0,
 'архивированный материал немедленно исчезает из player projection');
reset role;
rollback;
