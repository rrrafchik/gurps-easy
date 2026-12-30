-- 0037: campaign trait catalog and self-service advantage/disadvantage progression.
-- The catalog is the trusted source of point costs. No player-supplied prices.
begin;

create table public.campaign_trait_catalog (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  trait_type text not null check (trait_type in ('advantage','disadvantage')),
  name text not null check (length(btrim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 2000),
  cost_mode text not null check (cost_mode in ('fixed','per_level')),
  base_cost integer not null check (base_cost between 1 and 1000),
  max_level integer not null default 1 check (max_level between 1 and 100),
  source text not null default 'campaign custom' check (length(source) <= 300),
  archived_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint campaign_trait_catalog_fixed_level check (cost_mode <> 'fixed' or max_level = 1)
);
create index campaign_trait_catalog_campaign_idx
  on public.campaign_trait_catalog(campaign_id, trait_type, name);

alter table public.campaign_trait_catalog enable row level security;
revoke all on public.campaign_trait_catalog from public, anon, authenticated;
grant select on public.campaign_trait_catalog to authenticated, service_role;
grant all on public.campaign_trait_catalog to service_role;

create table public.character_trait_write_permits (
  transaction_id bigint not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  expected_old_advantages jsonb not null,
  expected_new_advantages jsonb not null,
  expected_old_disadvantages jsonb not null,
  expected_new_disadvantages jsonb not null,
  primary key (transaction_id, character_id)
);
alter table public.character_trait_write_permits enable row level security;
revoke all on public.character_trait_write_permits from public, anon, authenticated;
grant all on public.character_trait_write_permits to service_role;

create table public.character_trait_adjustment_operations (
  actor_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  catalog_trait_id uuid not null references public.campaign_trait_catalog(id),
  direction smallint not null check (direction in (-1,1)),
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key)
);
alter table public.character_trait_adjustment_operations enable row level security;
revoke all on public.character_trait_adjustment_operations from public, anon, authenticated;
grant all on public.character_trait_adjustment_operations to service_role;

create or replace function public.guard_owner_character_traits()
returns trigger language plpgsql security definer set search_path = ''
as $guard$
declare
  v_permitted boolean := false;
  v_old_advantages jsonb;
  v_new_advantages jsonb;
  v_old_disadvantages jsonb;
  v_new_disadvantages jsonb;
begin
  if auth.uid() is null then
    return new;
  end if;

  v_new_advantages := coalesce(new.data->'advantages','[]'::jsonb);
  v_new_disadvantages := coalesce(new.data->'disadvantages','[]'::jsonb);
  if tg_op = 'INSERT' then
    if jsonb_typeof(v_new_advantages) <> 'array' or jsonb_typeof(v_new_disadvantages) <> 'array' then
      raise exception 'Списки преимуществ и недостатков должны быть массивами' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_new_advantages || v_new_disadvantages) e(value)
      where e.value ? 'catalog_id' or e.value->'progression_locked' = 'true'::jsonb
    ) then
      raise exception 'Покупки черт выполняются через CP-развитие' using errcode = '42501';
    end if;
    return new;
  end if;

  v_old_advantages := coalesce(old.data->'advantages','[]'::jsonb);
  v_old_disadvantages := coalesce(old.data->'disadvantages','[]'::jsonb);
  if v_old_advantages is distinct from v_new_advantages
    or v_old_disadvantages is distinct from v_new_disadvantages then
    if exists (
      select 1 from jsonb_array_elements(v_old_advantages || v_old_disadvantages) e(value)
      where e.value ? 'catalog_id' or e.value->'progression_locked' = 'true'::jsonb
    ) or exists (
      select 1 from jsonb_array_elements(v_new_advantages || v_new_disadvantages) e(value)
      where e.value ? 'catalog_id' or e.value->'progression_locked' = 'true'::jsonb
    ) then
      select exists (
        select 1 from public.character_trait_write_permits p
        where p.transaction_id = txid_current()
          and p.character_id = new.id and p.actor_id = auth.uid()
          and p.expected_old_advantages = v_old_advantages
          and p.expected_new_advantages = v_new_advantages
          and p.expected_old_disadvantages = v_old_disadvantages
          and p.expected_new_disadvantages = v_new_disadvantages
      ) into v_permitted;
      if not v_permitted then
        raise exception 'Оплаченные преимущества и недостатки можно менять только через CP-развитие'
          using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end
$guard$;

drop trigger if exists guard_owner_character_traits on public.characters;
create trigger guard_owner_character_traits
before insert or update of data on public.characters
for each row execute function public.guard_owner_character_traits();

create or replace function public.list_campaign_trait_catalog(p_campaign_id uuid)
returns setof public.campaign_trait_catalog
language plpgsql security definer set search_path = ''
as $list$
begin
  if auth.uid() is null or p_campaign_id is null or not app.is_member(p_campaign_id) then
    raise exception 'Нет доступа к каталогу черт кампании' using errcode = '42501';
  end if;
  return query
    select c.* from public.campaign_trait_catalog c
    where c.campaign_id = p_campaign_id
      and (c.archived_at is null or app.has_permission(p_campaign_id,'character.manage'))
    order by c.trait_type, c.name;
end
$list$;

create or replace function public.save_campaign_trait_catalog_entry(
  p_campaign_id uuid,
  p_trait_id uuid,
  p_trait_type text,
  p_name text,
  p_description text,
  p_cost_mode text,
  p_base_cost integer,
  p_max_level integer,
  p_source text
) returns public.campaign_trait_catalog
language plpgsql security definer set search_path = ''
as $save$
declare
  v_trait public.campaign_trait_catalog%rowtype;
begin
  if auth.uid() is null or p_campaign_id is null
    or not app.has_permission(p_campaign_id,'character.manage') then
    raise exception 'Управлять каталогом черт может только мастер' using errcode = '42501';
  end if;
  if p_trait_type is null or p_trait_type not in ('advantage','disadvantage')
    or p_cost_mode is null or p_cost_mode not in ('fixed','per_level')
    or p_name is null or length(btrim(p_name)) not between 1 and 120
    or p_description is null or length(p_description)>2000
    or p_base_cost not between 1 and 1000
    or p_max_level not between 1 and 100
    or (p_cost_mode='fixed' and p_max_level<>1)
    or p_source is null or length(p_source)>300 then
    raise exception 'Некорректные параметры черты кампании' using errcode = '22023';
  end if;

  if p_trait_id is null then
    insert into public.campaign_trait_catalog(
      campaign_id,trait_type,name,description,cost_mode,base_cost,max_level,source,created_by
    ) values (
      p_campaign_id,p_trait_type,btrim(p_name),p_description,p_cost_mode,p_base_cost,p_max_level,btrim(p_source),auth.uid()
    ) returning * into v_trait;
  else
    select * into v_trait from public.campaign_trait_catalog
    where id=p_trait_id and campaign_id=p_campaign_id for update;
    if not found then raise exception 'Черта каталога не найдена' using errcode='22023'; end if;
    if (v_trait.cost_mode,v_trait.base_cost,v_trait.max_level,v_trait.trait_type)
      is distinct from (p_cost_mode,p_base_cost,p_max_level,p_trait_type)
      and exists (
        select 1 from public.characters ch
        where ch.campaign_id=p_campaign_id
          and (
            exists (select 1 from jsonb_array_elements(coalesce(ch.data->'advantages','[]'::jsonb)) e(value) where e.value->>'catalog_id'=p_trait_id::text)
            or exists (select 1 from jsonb_array_elements(coalesce(ch.data->'disadvantages','[]'::jsonb)) e(value) where e.value->>'catalog_id'=p_trait_id::text)
          )
      ) then
      raise exception 'Нельзя менять тип и стоимость черты после её использования персонажами' using errcode='22023';
    end if;
    update public.campaign_trait_catalog set
      trait_type=p_trait_type,name=btrim(p_name),description=p_description,cost_mode=p_cost_mode,
      base_cost=p_base_cost,max_level=p_max_level,source=btrim(p_source),updated_at=now()
    where id=p_trait_id returning * into v_trait;
  end if;
  return v_trait;
end
$save$;

create or replace function public.archive_campaign_trait_catalog_entry(p_campaign_id uuid,p_trait_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $archive$
begin
  if auth.uid() is null or not app.has_permission(p_campaign_id,'character.manage') then
    raise exception 'Управлять каталогом черт может только мастер' using errcode='42501';
  end if;
  update public.campaign_trait_catalog set archived_at=coalesce(archived_at,now()),updated_at=now()
  where id=p_trait_id and campaign_id=p_campaign_id;
  return found;
end
$archive$;

create or replace function public.adjust_character_trait(
  p_character_id uuid,
  p_catalog_trait_id uuid,
  p_direction integer,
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
begin
  if auth.uid() is null or p_character_id is null or p_catalog_trait_id is null
    or p_direction is null or p_direction not in (-1,1) or p_idempotency_key is null then
    raise exception 'Некорректная операция развития черты' using errcode='22023';
  end if;

  insert into public.character_trait_adjustment_operations(actor_id,idempotency_key,character_id,catalog_trait_id,direction)
  values(auth.uid(),p_idempotency_key,p_character_id,p_catalog_trait_id,p_direction)
  on conflict(actor_id,idempotency_key) do nothing;
  select * into v_operation from public.character_trait_adjustment_operations
  where actor_id=auth.uid() and idempotency_key=p_idempotency_key for update;
  if not found or v_operation.character_id<>p_character_id
    or v_operation.catalog_trait_id<>p_catalog_trait_id or v_operation.direction<>p_direction then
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
  v_old_advantages:=coalesce(v_character.data->'advantages','[]'::jsonb);
  v_old_disadvantages:=coalesce(v_character.data->'disadvantages','[]'::jsonb);
  v_old_entries:=case when v_type='advantage' then v_old_advantages else v_old_disadvantages end;
  if jsonb_typeof(v_old_entries)<>'array' then raise exception 'Список черт повреждён' using errcode='22023'; end if;

  select (ordinality-1)::integer,value into v_index,v_entry
  from jsonb_array_elements(v_old_entries) with ordinality
  where value->>'catalog_id'=p_catalog_trait_id::text;

  if v_entry is not null then
    v_level:=coalesce((v_entry->>'level')::integer,0);
  end if;
  if v_level<0 or v_level>v_catalog.max_level then
    raise exception 'Сохранённый уровень черты некорректен' using errcode='22023';
  end if;

  if p_direction=1 then
    if v_catalog.cost_mode='fixed' and v_level>0 then
      raise exception 'Фиксированная черта уже приобретена' using errcode='22023';
    end if;
    v_new_level:=v_level+1;
    if v_new_level>v_catalog.max_level then raise exception 'Достигнут максимальный уровень черты' using errcode='22023'; end if;
    if v_type='advantage' then v_cost:=v_catalog.base_cost; end if;
  else
    if v_level=0 then raise exception 'У персонажа нет активной черты для снятия' using errcode='22023'; end if;
    v_new_level:=v_level-1;
    if v_type='disadvantage' then v_cost:=v_catalog.base_cost; end if;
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
      'points',(case when v_type='advantage' then 1 else -1 end)*v_catalog.base_cost*v_new_level,
      'progression_locked',true
    );
    v_new_entries:=v_old_entries||jsonb_build_array(v_entry);
  else
    v_entry:=jsonb_set(v_entry,'{level}',to_jsonb(v_new_level),true);
    v_entry:=jsonb_set(v_entry,'{points}',to_jsonb((case when v_type='advantage' then 1 else -1 end)*v_catalog.base_cost*v_new_level),true);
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
        'direction',p_direction,'cost',v_cost,'points',(case when v_type='advantage' then 1 else -1 end)*v_catalog.base_cost*v_new_level),
      jsonb_build_object('character_name',v_character.name));
  end if;

  insert into public.campaign_notifications(campaign_id,recipient_id,actor_id,notification_type,payload)
  select v_character.campaign_id,m.user_id,auth.uid(),'character_progression_changed',
    jsonb_build_object('kind','trait','trait_id',p_catalog_trait_id,'trait_name',v_catalog.name,
      'trait_type',v_type,'character_id',p_character_id,'character_name',v_character.name,
      'previous_level',v_level,'new_level',v_new_level,'direction',p_direction,'cost',v_cost,'refunded',0)
  from public.campaign_members m
  where m.campaign_id=v_character.campaign_id and m.removed_at is null
    and m.role in ('owner','gm') and m.user_id<>auth.uid();
  get diagnostics v_notification_count=row_count;

  v_result:=jsonb_build_object('character_id',p_character_id,'trait_id',p_catalog_trait_id,
    'trait_type',v_type,'trait_name',v_catalog.name,'previous_level',v_level,
    'new_level',v_new_level,'cost',v_cost,'refunded',0,'available',v_balance-v_cost,
    'notification_count',v_notification_count,'session_event_created',v_session_id is not null);
  update public.character_trait_adjustment_operations set result=v_result
  where actor_id=auth.uid() and idempotency_key=p_idempotency_key;
  return v_result;
end
$adjust$;

revoke all on function public.guard_owner_character_traits() from public,anon,authenticated;
grant execute on function public.guard_owner_character_traits() to service_role;
revoke all on function public.list_campaign_trait_catalog(uuid) from public,anon,authenticated;
grant execute on function public.list_campaign_trait_catalog(uuid) to authenticated,service_role;
revoke all on function public.save_campaign_trait_catalog_entry(uuid,uuid,text,text,text,text,integer,integer,text) from public,anon,authenticated;
grant execute on function public.save_campaign_trait_catalog_entry(uuid,uuid,text,text,text,text,integer,integer,text) to authenticated,service_role;
revoke all on function public.archive_campaign_trait_catalog_entry(uuid,uuid) from public,anon,authenticated;
grant execute on function public.archive_campaign_trait_catalog_entry(uuid,uuid) to authenticated,service_role;
revoke all on function public.adjust_character_trait(uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.adjust_character_trait(uuid,uuid,integer,uuid) to authenticated,service_role;

commit;
