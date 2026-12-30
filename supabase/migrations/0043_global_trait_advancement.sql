-- 0043: use site-wide library entries for character advantages/disadvantages.
-- Existing campaign catalog rows remain readable for historical character data.
begin;

create table public.character_global_trait_operations (
  actor_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  library_entry_id uuid not null references public.global_library_entries(id),
  direction smallint not null check(direction in (-1,1)),
  result jsonb,
  created_at timestamptz not null default now(),
  primary key(actor_id,idempotency_key)
);
alter table public.character_global_trait_operations enable row level security;
revoke all on public.character_global_trait_operations from public,anon,authenticated;
grant all on public.character_global_trait_operations to service_role;

create or replace function public.adjust_character_global_trait(
 p_character_id uuid,p_library_entry_id uuid,p_direction integer,p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
 v_character public.characters%rowtype;
 v_entry public.global_library_entries%rowtype;
 v_operation public.character_global_trait_operations%rowtype;
 v_type text;
 v_field text;
 v_old_entries jsonb;
 v_new_entries jsonb;
 v_old_advantages jsonb;
 v_new_advantages jsonb;
 v_old_disadvantages jsonb;
 v_new_disadvantages jsonb;
 v_trait jsonb;
 v_index integer;
 v_level integer:=0;
 v_new_level integer;
 v_cost integer:=0;
 v_balance bigint;
 v_delta integer:=0;
 v_session_id uuid;
 v_notifications integer:=0;
 v_result jsonb;
begin
 if auth.uid() is null or p_character_id is null or p_library_entry_id is null
  or p_direction is null or p_direction not in (-1,1) or p_idempotency_key is null then
  raise exception 'Некорректная операция изменения черты' using errcode='22023';
 end if;

 insert into public.character_global_trait_operations(actor_id,idempotency_key,character_id,library_entry_id,direction)
 values(auth.uid(),p_idempotency_key,p_character_id,p_library_entry_id,p_direction)
 on conflict(actor_id,idempotency_key) do nothing;
 select * into v_operation from public.character_global_trait_operations
 where actor_id=auth.uid() and idempotency_key=p_idempotency_key for update;
 if not found or v_operation.character_id<>p_character_id
  or v_operation.library_entry_id<>p_library_entry_id or v_operation.direction<>p_direction then
  raise exception 'Ключ повтора уже использован для другой операции' using errcode='22023';
 end if;
 if v_operation.result is not null then return v_operation.result; end if;

 select * into v_character from public.characters
 where id=p_character_id and archived_at is null for update;
 if not found or v_character.owner_id<>auth.uid() or not app.is_member(v_character.campaign_id) then
  raise exception 'Только владелец персонажа может изменять черты' using errcode='42501';
 end if;
 select * into v_entry from public.global_library_entries
 where id=p_library_entry_id and archived_at is null for share;
 if not found or v_entry.entry_type not in ('advantage','disadvantage')
  or v_entry.cost_mode not in ('fixed','per_level') or v_entry.base_cost is null then
  raise exception 'Черта отсутствует в общей библиотеке или не имеет проверенной стоимости' using errcode='22023';
 end if;

 v_type:=v_entry.entry_type;
 v_field:=case when v_type='advantage' then 'advantages' else 'disadvantages' end;
 v_old_advantages:=coalesce(v_character.data->'advantages','[]'::jsonb);
 v_old_disadvantages:=coalesce(v_character.data->'disadvantages','[]'::jsonb);
 v_old_entries:=case when v_type='advantage' then v_old_advantages else v_old_disadvantages end;
 if jsonb_typeof(v_old_entries)<>'array' then raise exception 'Список черт повреждён' using errcode='22023'; end if;

 select (ordinality-1)::integer,value into v_index,v_trait
 from jsonb_array_elements(v_old_entries) with ordinality
 where value->>'library_entry_id'=p_library_entry_id::text
    or value->>'catalog_id'=p_library_entry_id::text;

 if v_trait is not null then v_level:=coalesce((v_trait->>'level')::integer,0); end if;
 if v_level<0 or v_level>v_entry.max_level then raise exception 'Сохранённый уровень черты некорректен' using errcode='22023'; end if;

 if p_direction=1 then
  if v_entry.cost_mode='fixed' and v_level>0 then raise exception 'Фиксированная черта уже приобретена' using errcode='22023'; end if;
  v_new_level:=v_level+1;
  if v_new_level>v_entry.max_level then raise exception 'Достигнут максимальный уровень черты' using errcode='22023'; end if;
  if v_type='advantage' then
   v_cost:=case when v_entry.cost_mode='fixed' then v_entry.base_cost else v_entry.base_cost end;
   v_delta:=-v_cost;
  end if;
 else
  if v_level=0 then raise exception 'У персонажа нет активной черты для снятия' using errcode='22023'; end if;
  v_new_level:=v_level-1;
  if v_type='disadvantage' then
   v_cost:=v_entry.base_cost;
   v_delta:=-v_cost;
  end if;
 end if;

 select coalesce(sum(delta),0) into v_balance from public.character_point_ledger where character_id=p_character_id;
 if v_balance<v_cost then raise exception 'Недостаточно CP: требуется %, доступно %',v_cost,v_balance using errcode='22023'; end if;

 if v_trait is null then
  v_trait:=jsonb_build_object('id',gen_random_uuid()::text,'library_entry_id',p_library_entry_id::text,
   'name',v_entry.name,'notes',v_entry.summary,'cost_mode',v_entry.cost_mode,'base_cost',v_entry.base_cost,
   'level',v_new_level,'max_level',v_entry.max_level,'points',(case when v_type='advantage' then 1 else -1 end)*v_entry.base_cost*v_new_level,
   'progression_locked',true,'source',v_entry.source);
  v_new_entries:=v_old_entries||jsonb_build_array(v_trait);
 else
  v_trait:=jsonb_set(v_trait,'{level}',to_jsonb(v_new_level),true);
  v_trait:=jsonb_set(v_trait,'{points}',to_jsonb((case when v_type='advantage' then 1 else -1 end)*v_entry.base_cost*v_new_level),true);
  v_trait:=jsonb_set(v_trait,'{progression_locked}','true'::jsonb,true);
  v_trait:=jsonb_set(v_trait,'{library_entry_id}',to_jsonb(p_library_entry_id::text),true);
  v_new_entries:=jsonb_set(v_old_entries,array[v_index::text],v_trait,false);
 end if;
 if v_type='advantage' then v_new_advantages:=v_new_entries;v_new_disadvantages:=v_old_disadvantages;
 else v_new_advantages:=v_old_advantages;v_new_disadvantages:=v_new_entries; end if;

 insert into public.character_trait_write_permits(transaction_id,character_id,actor_id,
  expected_old_advantages,expected_new_advantages,expected_old_disadvantages,expected_new_disadvantages)
 values(txid_current(),p_character_id,auth.uid(),v_old_advantages,v_new_advantages,v_old_disadvantages,v_new_disadvantages);
 update public.characters set data=jsonb_set(jsonb_set(data,'{advantages}',v_new_advantages,true),
  '{disadvantages}',v_new_disadvantages,true),version=version+1,updated_at=now() where id=p_character_id;
 delete from public.character_trait_write_permits where transaction_id=txid_current()
  and character_id=p_character_id and actor_id=auth.uid();

 if v_delta<>0 then
  insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
  values(v_character.campaign_id,p_character_id,auth.uid(),'spend',v_type||'s',v_delta,
   case when p_direction=1 then 'Покупка преимущества «' else 'Снятие недостатка «' end
   ||v_entry.name||'» (уровень '||v_new_level||')');
 end if;

 select s.id into v_session_id from public.game_sessions s
 where s.campaign_id=v_character.campaign_id and s.status='active' order by s.started_at desc limit 1;
 if v_session_id is not null then
  insert into public.session_events(session_id,character_id,actor_id,event_type,event_data,snapshot)
  values(v_session_id,p_character_id,auth.uid(),'trait_adjusted',
   jsonb_build_object('library_entry_id',p_library_entry_id,'trait_name',v_entry.name,'trait_type',v_type,
    'previous_level',v_level,'new_level',v_new_level,'direction',p_direction,'cost',v_cost),
   jsonb_build_object('character_name',v_character.name));
 end if;

 insert into public.campaign_notifications(campaign_id,recipient_id,actor_id,notification_type,payload)
 select v_character.campaign_id,m.user_id,auth.uid(),'character_progression_changed',
  jsonb_build_object('kind','trait','library_entry_id',p_library_entry_id,'trait_name',v_entry.name,
   'trait_type',v_type,'character_id',p_character_id,'character_name',v_character.name,
   'previous_level',v_level,'new_level',v_new_level,'direction',p_direction,'cost',v_cost,'refunded',0)
 from public.campaign_members m where m.campaign_id=v_character.campaign_id and m.removed_at is null
  and m.role in ('owner','gm') and m.user_id<>auth.uid();
 get diagnostics v_notifications=row_count;

 v_result:=jsonb_build_object('character_id',p_character_id,'library_entry_id',p_library_entry_id,
  'trait_type',v_type,'trait_name',v_entry.name,'previous_level',v_level,'new_level',v_new_level,
  'cost',v_cost,'refunded',0,'available',v_balance-v_cost,'notification_count',v_notifications,
  'session_event_created',v_session_id is not null);
 update public.character_global_trait_operations set result=v_result
 where actor_id=auth.uid() and idempotency_key=p_idempotency_key;
 return v_result;
end $$;

revoke all on function public.adjust_character_global_trait(uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.adjust_character_global_trait(uuid,uuid,integer,uuid) to authenticated,service_role;
commit;
