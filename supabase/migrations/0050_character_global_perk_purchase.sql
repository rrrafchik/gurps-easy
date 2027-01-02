-- 0050: secure one-time purchase of global-library perks.
begin;

alter table public.character_point_ledger
 drop constraint if exists character_point_ledger_category_check;
alter table public.character_point_ledger
 add constraint character_point_ledger_category_check
 check (category in ('session','attributes','secondary','skills','advantages','disadvantages','abilities','correction','perks'));

create table public.character_global_perk_operations (
 actor_id uuid not null references auth.users(id) on delete cascade,
 idempotency_key uuid not null,
 character_id uuid not null references public.characters(id) on delete cascade,
 library_entry_id uuid not null references public.global_library_entries(id),
 selected_cost integer not null check(selected_cost between 1 and 1000),
 result jsonb,
 created_at timestamptz not null default now(),
 primary key(actor_id,idempotency_key)
);
alter table public.character_global_perk_operations enable row level security;
revoke all on public.character_global_perk_operations from public,anon,authenticated;
grant all on public.character_global_perk_operations to service_role;

create table public.character_perk_write_permits (
 transaction_id bigint not null,
 character_id uuid not null references public.characters(id) on delete cascade,
 actor_id uuid not null references auth.users(id) on delete cascade,
 expected_old_perks jsonb not null,
 expected_new_perks jsonb not null,
 primary key(transaction_id,character_id,actor_id)
);
alter table public.character_perk_write_permits enable row level security;
revoke all on public.character_perk_write_permits from public,anon,authenticated;
grant all on public.character_perk_write_permits to service_role;

create or replace function public.guard_character_perk_writes()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_old jsonb; v_new jsonb; v_allowed boolean;
begin
 v_new:=coalesce(new.data->'perks','[]'::jsonb);
 if jsonb_typeof(v_new) is distinct from 'array' then
  raise exception 'Список перков должен быть массивом' using errcode='22023';
 end if;
 if tg_op='INSERT' then
  if jsonb_array_length(v_new)>0 then
   raise exception 'Начальные перки пока нельзя добавлять: проверка стартового бюджета CP не реализована' using errcode='42501';
  end if;
  return new;
 end if;
 v_old:=coalesce(old.data->'perks','[]'::jsonb);
 if v_old is not distinct from v_new then return new; end if;
 select exists(
  select 1 from public.character_perk_write_permits p
  where p.transaction_id=txid_current() and p.character_id=new.id
   and p.actor_id=auth.uid() and p.expected_old_perks=v_old and p.expected_new_perks=v_new
 ) into v_allowed;
 if not v_allowed then
  raise exception 'Перки можно менять только через защищённую операцию покупки' using errcode='42501';
 end if;
 return new;
end $$;

drop trigger if exists characters_guard_perk_writes on public.characters;
create trigger characters_guard_perk_writes
before insert or update of data on public.characters
for each row execute function public.guard_character_perk_writes();
revoke all on function public.guard_character_perk_writes() from public,anon,authenticated;
grant execute on function public.guard_character_perk_writes() to service_role;

create or replace function public.purchase_character_global_perk(
 p_character_id uuid,p_library_entry_id uuid,p_selected_cost integer,p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_character public.characters%rowtype;
 v_entry public.global_library_entries%rowtype;
 v_operation public.character_global_perk_operations%rowtype;
 v_old jsonb; v_new jsonb; v_perk jsonb;
 v_balance bigint; v_session_id uuid; v_notifications integer:=0; v_result jsonb;
begin
 if auth.uid() is null or p_character_id is null or p_library_entry_id is null
  or p_selected_cost is null or p_selected_cost not between 1 and 1000 or p_idempotency_key is null then
  raise exception 'Некорректная покупка перка' using errcode='22023';
 end if;

 insert into public.character_global_perk_operations(actor_id,idempotency_key,character_id,library_entry_id,selected_cost)
 values(auth.uid(),p_idempotency_key,p_character_id,p_library_entry_id,p_selected_cost)
 on conflict(actor_id,idempotency_key) do nothing;
 select * into v_operation from public.character_global_perk_operations
 where actor_id=auth.uid() and idempotency_key=p_idempotency_key for update;
 if not found or v_operation.character_id<>p_character_id
  or v_operation.library_entry_id<>p_library_entry_id or v_operation.selected_cost<>p_selected_cost then
  raise exception 'Ключ повтора уже использован для другой покупки' using errcode='22023';
 end if;
 if v_operation.result is not null then return v_operation.result; end if;

 select * into v_character from public.characters
 where id=p_character_id and archived_at is null for update;
 if not found or v_character.owner_id<>auth.uid() or not app.is_member(v_character.campaign_id) then
  raise exception 'Только владелец персонажа может покупать перки' using errcode='42501';
 end if;
 select * into v_entry from public.global_library_entries
 where id=p_library_entry_id and archived_at is null for share;
 if not found or v_entry.entry_type<>'perk' or v_entry.max_level<>1
  or v_entry.rules_data->>'modifiable' is distinct from 'false'
  or v_entry.cost_mode not in ('fixed','variable') then
  raise exception 'Перк отсутствует в библиотеке или не имеет проверенной стоимости' using errcode='22023';
 end if;
 if v_entry.cost_mode='fixed' and (v_entry.base_cost is null or p_selected_cost<>v_entry.base_cost) then
  raise exception 'Выбрана неверная стоимость фиксированного перка' using errcode='22023';
 end if;
 if v_entry.cost_mode='variable' then
  if v_entry.rules_data #>> '{cost,type}' is distinct from 'range'
   or jsonb_typeof(v_entry.rules_data #> '{cost,min}') is distinct from 'number'
   or jsonb_typeof(v_entry.rules_data #> '{cost,max}') is distinct from 'number'
   or (v_entry.rules_data #>> '{cost,min}')::numeric<>trunc((v_entry.rules_data #>> '{cost,min}')::numeric)
   or (v_entry.rules_data #>> '{cost,max}')::numeric<>trunc((v_entry.rules_data #>> '{cost,max}')::numeric)
   or (v_entry.rules_data #>> '{cost,min}')::numeric<1
   or (v_entry.rules_data #>> '{cost,max}')::numeric<(v_entry.rules_data #>> '{cost,min}')::numeric
   or (v_entry.rules_data #>> '{cost,max}')::numeric>1000
   or p_selected_cost<(v_entry.rules_data #>> '{cost,min}')::integer
   or p_selected_cost>(v_entry.rules_data #>> '{cost,max}')::integer then
   raise exception 'Стоимость перка вне допустимого диапазона' using errcode='22023';
  end if;
 end if;

 v_old:=coalesce(v_character.data->'perks','[]'::jsonb);
 if jsonb_typeof(v_old) is distinct from 'array' then raise exception 'Список перков повреждён' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(v_old) x where x->>'library_entry_id'=p_library_entry_id::text) then
  raise exception 'Этот перк уже приобретён' using errcode='22023';
 end if;
 select coalesce(sum(delta),0) into v_balance from public.character_point_ledger where character_id=p_character_id;
 if v_balance<p_selected_cost then
  raise exception 'Недостаточно CP: требуется %, доступно %',p_selected_cost,v_balance using errcode='22023';
 end if;

 v_perk:=jsonb_build_object(
  'id',gen_random_uuid()::text,'library_entry_id',p_library_entry_id::text,
  'name',v_entry.name,'notes',v_entry.summary,'cost',p_selected_cost,
  'cost_mode',v_entry.cost_mode,'base_cost',v_entry.base_cost,
  'progression_locked',true,'source',v_entry.source
 );
 v_new:=v_old||jsonb_build_array(v_perk);
 insert into public.character_perk_write_permits(transaction_id,character_id,actor_id,expected_old_perks,expected_new_perks)
 values(txid_current(),p_character_id,auth.uid(),v_old,v_new);
 update public.characters set data=jsonb_set(data,'{perks}',v_new,true),version=version+1,updated_at=now()
 where id=p_character_id;
 delete from public.character_perk_write_permits
 where transaction_id=txid_current() and character_id=p_character_id and actor_id=auth.uid();

 insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
 values(v_character.campaign_id,p_character_id,auth.uid(),'spend','perks',-p_selected_cost,
  'Покупка перка «'||v_entry.name||'»');

 select s.id into v_session_id from public.game_sessions s
 where s.campaign_id=v_character.campaign_id and s.status='active' order by s.started_at desc limit 1;
 if v_session_id is not null then
  insert into public.session_events(session_id,character_id,actor_id,event_type,event_data,snapshot)
  values(v_session_id,p_character_id,auth.uid(),'perk_purchased',
   jsonb_build_object('library_entry_id',p_library_entry_id,'perk_name',v_entry.name,'cost',p_selected_cost),
   jsonb_build_object('character_name',v_character.name));
 end if;

 insert into public.campaign_notifications(campaign_id,recipient_id,actor_id,notification_type,payload)
 select v_character.campaign_id,m.user_id,auth.uid(),'character_progression_changed',
  jsonb_build_object('kind','perk','library_entry_id',p_library_entry_id,'trait_name',v_entry.name,
   'character_id',p_character_id,'character_name',v_character.name,'cost',p_selected_cost,'direction',1)
 from public.campaign_members m where m.campaign_id=v_character.campaign_id
  and m.removed_at is null and m.role in ('owner','gm') and m.user_id<>auth.uid();
 get diagnostics v_notifications=row_count;

 v_result:=jsonb_build_object('character_id',p_character_id,'library_entry_id',p_library_entry_id,
  'perk_name',v_entry.name,'cost',p_selected_cost,'available',v_balance-p_selected_cost,
  'notification_count',v_notifications,'session_event_created',v_session_id is not null);
 update public.character_global_perk_operations set result=v_result
 where actor_id=auth.uid() and idempotency_key=p_idempotency_key;
 return v_result;
end $$;

revoke all on function public.purchase_character_global_perk(uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.purchase_character_global_perk(uuid,uuid,integer,uuid) to authenticated,service_role;

commit;
