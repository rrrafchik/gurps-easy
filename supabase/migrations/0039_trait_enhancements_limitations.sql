-- 0039: campaign-defined enhancements/limitations for catalog-backed advantages.
-- Prices and modifier percentages are resolved on the server from the GM-owned catalog.
begin;

alter table public.campaign_trait_catalog
  add column allowed_modifiers jsonb not null default '[]'::jsonb
  check (jsonb_typeof(allowed_modifiers) = 'array');

alter table public.character_trait_adjustment_operations
  add column modifier_ids uuid[] not null default '{}'::uuid[];

create or replace function public.save_campaign_trait_catalog_entry_v2(
  p_campaign_id uuid,
  p_trait_id uuid,
  p_trait_type text,
  p_name text,
  p_description text,
  p_cost_mode text,
  p_base_cost integer,
  p_max_level integer,
  p_source text,
  p_allowed_modifiers jsonb
) returns public.campaign_trait_catalog
language plpgsql security definer set search_path = ''
as $save$
declare
  v_trait public.campaign_trait_catalog%rowtype;
  v_modifier jsonb;
  v_seen text[] := '{}'::text[];
  v_limitations integer := 0;
  v_enhancements integer := 0;
  v_id text;
  v_percent integer;
  v_kind text;
begin
  if auth.uid() is null or p_campaign_id is null
    or not app.has_permission(p_campaign_id,'character.manage') then
    raise exception 'Управлять каталогом черт может только мастер' using errcode='42501';
  end if;
  if p_allowed_modifiers is null or jsonb_typeof(p_allowed_modifiers)<>'array'
    or jsonb_array_length(p_allowed_modifiers)>30 then
    raise exception 'Список модификаторов должен содержать не более 30 элементов' using errcode='22023';
  end if;
  if p_trait_type<>'advantage' and jsonb_array_length(p_allowed_modifiers)>0 then
    raise exception 'Модификаторы в этом этапе доступны только преимуществам' using errcode='22023';
  end if;

  for v_modifier in select value from jsonb_array_elements(p_allowed_modifiers)
  loop
    v_id:=v_modifier->>'id';
    v_kind:=v_modifier->>'kind';
    if v_id is null or v_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or v_id=any(v_seen)
      or length(btrim(coalesce(v_modifier->>'name',''))) not between 1 and 100
      or v_kind is null or v_kind not in ('enhancement','limitation')
      or coalesce(v_modifier->>'percent','') !~ '^-?[0-9]+$' then
      raise exception 'Некорректное или повторяющееся описание модификатора' using errcode='22023';
    end if;
    v_percent:=(v_modifier->>'percent')::integer;
    if (v_kind='enhancement' and (v_percent<1 or v_percent>1000))
      or (v_kind='limitation' and (v_percent>-1 or v_percent< -80)) then
      raise exception 'Enhancement должен быть от +1%% до +1000%%, limitation — от −80%% до −1%%' using errcode='22023';
    end if;
    if length(coalesce(v_modifier->>'source',''))>300 then
      raise exception 'Источник модификатора слишком длинный' using errcode='22023';
    end if;
    if v_kind='limitation' then v_limitations:=v_limitations+v_percent;
    else v_enhancements:=v_enhancements+v_percent; end if;
    v_seen:=array_append(v_seen,v_id);
  end loop;
  if v_limitations < -80 then
    raise exception 'Сумма limitations не может быть ниже −80%%' using errcode='22023';
  end if;
  if v_enhancements > 1000 then
    raise exception 'Сумма enhancements не может превышать +1000%%' using errcode='22023';
  end if;

  v_trait:=public.save_campaign_trait_catalog_entry(
    p_campaign_id,p_trait_id,p_trait_type,p_name,p_description,
    p_cost_mode,p_base_cost,p_max_level,p_source
  );

  if v_trait.allowed_modifiers is distinct from p_allowed_modifiers and exists (
    select 1 from public.characters ch
    where ch.campaign_id=p_campaign_id
      and (
        exists (select 1 from jsonb_array_elements(coalesce(ch.data->'advantages','[]'::jsonb)) e(value)
          where e.value->>'catalog_id'=v_trait.id::text)
        or exists (select 1 from jsonb_array_elements(coalesce(ch.data->'disadvantages','[]'::jsonb)) e(value)
          where e.value->>'catalog_id'=v_trait.id::text)
      )
  ) then
    raise exception 'Нельзя менять набор модификаторов после покупки черты персонажем' using errcode='22023';
  end if;

  update public.campaign_trait_catalog
  set allowed_modifiers=p_allowed_modifiers,updated_at=now()
  where id=v_trait.id
  returning * into v_trait;
  return v_trait;
end
$save$;

create or replace function public.adjust_character_trait_v2(
  p_character_id uuid,
  p_catalog_trait_id uuid,
  p_direction integer,
  p_modifier_ids uuid[],
  p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $adjust$
declare
  v_character public.characters%rowtype;
  v_catalog public.campaign_trait_catalog%rowtype;
  v_operation public.character_trait_adjustment_operations%rowtype;
  v_type text;
  v_field text;
  v_old_entries jsonb;
  v_new_entries jsonb;
  v_old_advantages jsonb;
  v_new_advantages jsonb;
  v_old_disadvantages jsonb;
  v_new_disadvantages jsonb;
  v_entry jsonb;
  v_index integer;
  v_level integer := 0;
  v_new_level integer;
  v_cost integer := 0;
  v_balance bigint;
  v_session_id uuid;
  v_notification_count integer := 0;
  v_result jsonb;
  v_modifier_ids uuid[] := coalesce(p_modifier_ids,'{}'::uuid[]);
  v_modifier_ids_json jsonb;
  v_selected_modifiers jsonb := '[]'::jsonb;
  v_net_modifier integer := 0;
  v_final_old integer := 0;
  v_final_new integer := 0;
  v_limitations integer := 0;
  v_enhancements integer := 0;
begin
  if auth.uid() is null or p_character_id is null or p_catalog_trait_id is null
    or p_direction is null or p_direction not in (-1,1) or p_idempotency_key is null then
    raise exception 'Некорректная операция развития черты' using errcode='22023';
  end if;
  if cardinality(v_modifier_ids)>30 then
    raise exception 'Слишком много модификаторов' using errcode='22023';
  end if;
  if cardinality(v_modifier_ids)<>(select count(distinct u.id) from unnest(v_modifier_ids) as u(id)) then
    raise exception 'Модификатор выбран повторно' using errcode='22023';
  end if;
  select coalesce(array_agg(u.id order by u.id),'{}'::uuid[]) into v_modifier_ids
  from unnest(v_modifier_ids) as u(id);
  v_modifier_ids_json:=to_jsonb(v_modifier_ids);

  insert into public.character_trait_adjustment_operations(
    actor_id,idempotency_key,character_id,catalog_trait_id,direction,modifier_ids
  ) values(auth.uid(),p_idempotency_key,p_character_id,p_catalog_trait_id,p_direction,v_modifier_ids)
  on conflict(actor_id,idempotency_key) do nothing;
  select * into v_operation from public.character_trait_adjustment_operations
  where actor_id=auth.uid() and idempotency_key=p_idempotency_key for update;
  if not found or v_operation.character_id<>p_character_id
    or v_operation.catalog_trait_id<>p_catalog_trait_id or v_operation.direction<>p_direction
    or v_operation.modifier_ids<>v_modifier_ids then
    raise exception 'Ключ повтора уже использован для другой операции' using errcode='22023';
  end if;
  if v_operation.result is not null then return v_operation.result; end if;

  select * into v_character from public.characters
  where id=p_character_id and archived_at is null for update;
  if not found or v_character.owner_id<>auth.uid() or not app.is_member(v_character.campaign_id) then
    raise exception 'Только владелец персонажа может развивать черты' using errcode='42501';
  end if;
  select * into v_catalog from public.campaign_trait_catalog
  where id=p_catalog_trait_id and campaign_id=v_character.campaign_id
  for share;
  if not found or (p_direction=1 and v_catalog.archived_at is not null) then
    raise exception 'Черта недоступна в каталоге кампании' using errcode='22023';
  end if;

  v_type:=v_catalog.trait_type;
  v_field:=case when v_type='advantage' then 'advantages' else 'disadvantages' end;
  if v_type<>'advantage' and cardinality(v_modifier_ids)>0 then
    raise exception 'Модификаторы доступны только преимуществам' using errcode='22023';
  end if;

  select coalesce(jsonb_agg(m.value order by m.value->>'id'),'[]'::jsonb)
  into v_selected_modifiers
  from jsonb_array_elements(v_catalog.allowed_modifiers) m(value)
  where (m.value->>'id')::uuid=any(v_modifier_ids);
  if jsonb_array_length(v_selected_modifiers)<>cardinality(v_modifier_ids) then
    raise exception 'Выбранный модификатор отсутствует в каталоге кампании' using errcode='22023';
  end if;
  select coalesce(sum((m.value->>'percent')::integer),0),
         coalesce(sum(case when m.value->>'kind'='limitation' then (m.value->>'percent')::integer else 0 end),0)
  into v_net_modifier,v_limitations
  from jsonb_array_elements(v_selected_modifiers) m(value);
  select coalesce(sum((m.value->>'percent')::integer),0) into v_enhancements
  from jsonb_array_elements(v_selected_modifiers) m(value)
  where m.value->>'kind'='enhancement';
  if v_limitations < -80 then
    raise exception 'Сумма limitations не может быть ниже −80%%' using errcode='22023';
  end if;
  if v_enhancements > 1000 then
    raise exception 'Сумма enhancements не может превышать +1000%%' using errcode='22023';
  end if;

  v_old_advantages:=coalesce(v_character.data->'advantages','[]'::jsonb);
  v_old_disadvantages:=coalesce(v_character.data->'disadvantages','[]'::jsonb);
  v_old_entries:=case when v_type='advantage' then v_old_advantages else v_old_disadvantages end;
  if jsonb_typeof(v_old_entries)<>'array' then raise exception 'Список черт повреждён' using errcode='22023'; end if;

  select (ordinality-1)::integer,value into v_index,v_entry
  from jsonb_array_elements(v_old_entries) with ordinality
  where value->>'catalog_id'=p_catalog_trait_id::text;

  if v_entry is not null then v_level:=coalesce((v_entry->>'level')::integer,0); end if;
  if v_level<0 or v_level>v_catalog.max_level then
    raise exception 'Сохранённый уровень черты некорректен' using errcode='22023';
  end if;

  if v_entry is not null and v_type='advantage'
    and coalesce(v_entry->'modifier_ids','[]'::jsonb)<>v_modifier_ids_json then
    raise exception 'Набор модификаторов уже зафиксирован при первой покупке' using errcode='22023';
  end if;

  if p_direction=1 then
    if v_catalog.cost_mode='fixed' and v_level>0 then
      raise exception 'Фиксированная черта уже приобретена' using errcode='22023';
    end if;
    v_new_level:=v_level+1;
    if v_new_level>v_catalog.max_level then
      raise exception 'Достигнут максимальный уровень черты' using errcode='22023';
    end if;
  else
    if v_level=0 then raise exception 'У персонажа нет активной черты для снятия' using errcode='22023'; end if;
    v_new_level:=v_level-1;
  end if;

  if v_type='advantage' then
    v_final_old:=ceil(v_catalog.base_cost*v_level*(100+v_net_modifier)/100.0)::integer;
    v_final_new:=ceil(v_catalog.base_cost*v_new_level*(100+v_net_modifier)/100.0)::integer;
    if p_direction=1 then v_cost:=v_final_new-v_final_old; end if;
  else
    v_final_new:=v_catalog.base_cost*v_new_level;
    if p_direction=-1 then v_cost:=v_catalog.base_cost; end if;
  end if;

  select coalesce(sum(delta),0) into v_balance
  from public.character_point_ledger where character_id=p_character_id;
  if v_balance<v_cost then
    raise exception 'Недостаточно CP: требуется %, доступно %',v_cost,v_balance using errcode='22023';
  end if;

  if v_entry is null then
    v_entry:=jsonb_build_object(
      'id',gen_random_uuid()::text,'catalog_id',p_catalog_trait_id::text,
      'name',v_catalog.name,'notes',v_catalog.description,'cost_mode',v_catalog.cost_mode,
      'base_cost',v_catalog.base_cost,'level',v_new_level,
      'points',(case when v_type='advantage' then 1 else -1 end)*v_final_new,
      'final_cost',v_final_new,'net_modifier_percent',v_net_modifier,
      'modifier_ids',v_modifier_ids_json,'modifiers',v_selected_modifiers,
      'progression_locked',true
    );
    v_new_entries:=v_old_entries||jsonb_build_array(v_entry);
  else
    v_entry:=jsonb_set(v_entry,'{level}',to_jsonb(v_new_level),true);
    v_entry:=jsonb_set(v_entry,'{points}',to_jsonb((case when v_type='advantage' then 1 else -1 end)*v_final_new),true);
    v_entry:=jsonb_set(v_entry,'{final_cost}',to_jsonb(v_final_new),true);
    v_entry:=jsonb_set(v_entry,'{net_modifier_percent}',to_jsonb(v_net_modifier),true);
    v_entry:=jsonb_set(v_entry,'{modifier_ids}',v_modifier_ids_json,true);
    v_entry:=jsonb_set(v_entry,'{modifiers}',v_selected_modifiers,true);
    v_entry:=jsonb_set(v_entry,'{progression_locked}','true'::jsonb,true);
    v_new_entries:=jsonb_set(v_old_entries,array[v_index::text],v_entry,false);
  end if;

  if v_type='advantage' then
    v_new_advantages:=v_new_entries; v_new_disadvantages:=v_old_disadvantages;
  else
    v_new_advantages:=v_old_advantages; v_new_disadvantages:=v_new_entries;
  end if;

  insert into public.character_trait_write_permits(
    transaction_id,character_id,actor_id,expected_old_advantages,expected_new_advantages,
    expected_old_disadvantages,expected_new_disadvantages
  ) values(txid_current(),p_character_id,auth.uid(),v_old_advantages,v_new_advantages,
    v_old_disadvantages,v_new_disadvantages);
  update public.characters set
    data=jsonb_set(jsonb_set(data,'{advantages}',v_new_advantages,true),'{disadvantages}',v_new_disadvantages,true),
    version=version+1,updated_at=now()
  where id=p_character_id;
  delete from public.character_trait_write_permits
  where transaction_id=txid_current() and character_id=p_character_id and actor_id=auth.uid();

  if v_cost>0 then
    insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
    values(v_character.campaign_id,p_character_id,auth.uid(),'spend',v_type||'s',-v_cost,
      case when p_direction=1 then 'Покупка преимущества «' else 'Снятие недостатка «' end
      ||v_catalog.name||'» (уровень '||v_new_level||')');
  end if;

  select s.id into v_session_id from public.game_sessions s
  where s.campaign_id=v_character.campaign_id and s.status='active'
  order by s.started_at desc limit 1;
  if v_session_id is not null then
    insert into public.session_events(session_id,character_id,actor_id,event_type,event_data,snapshot)
    values(v_session_id,p_character_id,auth.uid(),'trait_adjusted',
      jsonb_build_object('trait_id',p_catalog_trait_id,'trait_name',v_catalog.name,
        'trait_type',v_type,'previous_level',v_level,'new_level',v_new_level,
        'direction',p_direction,'cost',v_cost,'points',(case when v_type='advantage' then 1 else -1 end)*v_final_new,
        'net_modifier_percent',v_net_modifier,'modifiers',v_selected_modifiers),
      jsonb_build_object('character_name',v_character.name));
  end if;

  insert into public.campaign_notifications(campaign_id,recipient_id,actor_id,notification_type,payload)
  select v_character.campaign_id,m.user_id,auth.uid(),'character_progression_changed',
    jsonb_build_object('kind','trait','trait_id',p_catalog_trait_id,'trait_name',v_catalog.name,
      'trait_type',v_type,'character_id',p_character_id,'character_name',v_character.name,
      'previous_level',v_level,'new_level',v_new_level,'direction',p_direction,'cost',v_cost,
      'refunded',0,'net_modifier_percent',v_net_modifier,'modifiers',v_selected_modifiers)
  from public.campaign_members m
  where m.campaign_id=v_character.campaign_id and m.removed_at is null
    and m.role in ('owner','gm') and m.user_id<>auth.uid();
  get diagnostics v_notification_count=row_count;

  v_result:=jsonb_build_object('character_id',p_character_id,'trait_id',p_catalog_trait_id,
    'trait_type',v_type,'trait_name',v_catalog.name,'previous_level',v_level,
    'new_level',v_new_level,'cost',v_cost,'base_cost',v_catalog.base_cost,'final_cost',v_final_new,
    'net_modifier_percent',v_net_modifier,'modifiers',v_selected_modifiers,'refunded',0,'available',v_balance-v_cost,
    'notification_count',v_notification_count,'session_event_created',v_session_id is not null);
  update public.character_trait_adjustment_operations set result=v_result
  where actor_id=auth.uid() and idempotency_key=p_idempotency_key;
  return v_result;
end
$adjust$;

create or replace function public.adjust_character_trait(
  p_character_id uuid,p_catalog_trait_id uuid,p_direction integer,p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $compat$
begin
  -- Legacy callers mean "no modifiers". The v2 function rejects this for a
  -- trait whose modifier selection was already fixed on an earlier purchase.
  return public.adjust_character_trait_v2(
    p_character_id,p_catalog_trait_id,p_direction,'{}'::uuid[],p_idempotency_key
  );
end
$compat$;
revoke all on function public.adjust_character_trait(uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.adjust_character_trait(uuid,uuid,integer,uuid) to authenticated,service_role;
revoke all on function public.adjust_character_trait_v2(uuid,uuid,integer,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.adjust_character_trait_v2(uuid,uuid,integer,uuid[],uuid) to authenticated,service_role;
revoke all on function public.save_campaign_trait_catalog_entry_v2(uuid,uuid,text,text,text,text,integer,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_campaign_trait_catalog_entry_v2(uuid,uuid,text,text,text,text,integer,integer,text,jsonb) to authenticated,service_role;

commit;
