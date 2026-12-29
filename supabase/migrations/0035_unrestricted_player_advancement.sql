-- 0035: remove advancement approvals; players spend their CP directly.
-- Decreases never refund CP. Every progression change can notify the campaign GM.
begin;

alter table public.character_attribute_purchase_operations
  add column direction smallint not null default 1 check (direction in (-1,1));

create table public.character_secondary_write_permits (
  transaction_id bigint not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  expected_old_adjustments jsonb not null,
  expected_new_adjustments jsonb not null,
  primary key (transaction_id, character_id)
);
alter table public.character_secondary_write_permits enable row level security;
revoke all on public.character_secondary_write_permits from public, anon, authenticated;
grant all on public.character_secondary_write_permits to service_role;

alter table public.campaign_notifications
  drop constraint if exists campaign_notifications_notification_type_check;
alter table public.campaign_notifications
  add constraint campaign_notifications_notification_type_check
  check (notification_type in ('attribute_purchased','character_progression_changed'));

create or replace function public.guard_owner_character_progression_data()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_field text;
  v_key text;
  v_value jsonb;
  v_old_adjustments jsonb;
  v_new_adjustments jsonb;
  v_old_value jsonb;
  v_new_value jsonb;
  v_permitted boolean := false;
begin
  if auth.uid() is null
    or auth.uid() is distinct from new.owner_id
    or app.has_permission(new.campaign_id, 'character.manage') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    foreach v_field in array array['secondary_adjustments', 'secondary_manual_adjustments'] loop
      v_new_adjustments := coalesce(new.data->v_field, '{}'::jsonb);
      if jsonb_typeof(v_new_adjustments) = 'null' then v_new_adjustments := '{}'::jsonb; end if;
      if jsonb_typeof(v_new_adjustments) is distinct from 'object' then
        raise exception 'Игрок не может задавать вторичные корректировки при создании персонажа' using errcode = '42501';
      end if;
      for v_key, v_value in select key, value from jsonb_each(v_new_adjustments) loop
        if v_key not in ('hp', 'fp', 'will', 'per', 'basicSpeed', 'basicMove')
          or jsonb_typeof(v_value) is distinct from 'number' or v_value <> '0'::jsonb then
          raise exception 'Игрок не может задавать вторичные корректировки при создании персонажа' using errcode = '42501';
        end if;
      end loop;
    end loop;
    return new;
  end if;

  if new.data->'attributes' is distinct from old.data->'attributes' then
    select exists (
      select 1 from public.character_attribute_write_permits p
      where p.transaction_id = txid_current()
        and p.character_id = new.id and p.actor_id = auth.uid()
        and p.expected_old_attributes = old.data->'attributes'
        and p.expected_new_attributes = new.data->'attributes'
    ) into v_permitted;
    if not v_permitted then
      raise exception 'Базовые характеристики можно менять только через операцию развития или мастером'
        using errcode = '42501';
    end if;
  end if;

  v_old_adjustments := coalesce(old.data->'secondary_adjustments', '{}'::jsonb);
  v_new_adjustments := coalesce(new.data->'secondary_adjustments', '{}'::jsonb);
  if jsonb_typeof(v_old_adjustments) = 'null' then v_old_adjustments := '{}'::jsonb; end if;
  if jsonb_typeof(v_new_adjustments) = 'null' then v_new_adjustments := '{}'::jsonb; end if;
  if v_old_adjustments is distinct from v_new_adjustments then
    select exists (
      select 1 from public.character_secondary_write_permits p
      where p.transaction_id = txid_current()
        and p.character_id = new.id and p.actor_id = auth.uid()
        and p.expected_old_adjustments = v_old_adjustments
        and p.expected_new_adjustments = v_new_adjustments
    ) into v_permitted;
    if not v_permitted then
      raise exception 'Оплаченные вторичные характеристики можно менять только через операцию развития'
        using errcode = '42501';
    end if;
  end if;

  foreach v_field in array array['secondary_manual_adjustments'] loop
    v_old_adjustments := coalesce(old.data->v_field, '{}'::jsonb);
    v_new_adjustments := coalesce(new.data->v_field, '{}'::jsonb);
    if jsonb_typeof(v_old_adjustments) = 'null' then v_old_adjustments := '{}'::jsonb; end if;
    if jsonb_typeof(v_new_adjustments) = 'null' then v_new_adjustments := '{}'::jsonb; end if;
    if v_old_adjustments is distinct from v_new_adjustments then
      raise exception 'Ручные корректировки доступны только мастеру' using errcode = '42501';
    end if;
  end loop;

  return new;
end
$$;

create or replace function public.purchase_character_attribute(p_character_id uuid, p_attribute text, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $purchase$
declare
  v_character public.characters%rowtype;
  v_cost integer;
  v_old_value integer;
  v_new_value integer;
  v_balance bigint;
  v_old_attributes jsonb;
  v_new_attributes jsonb;
  v_session_id uuid;
  v_notification_count integer := 0;
  v_attribute_numeric numeric;
  v_operation public.character_attribute_purchase_operations%rowtype;
  v_result jsonb;
begin
  if auth.uid() is null or p_attribute is null or p_attribute not in ('st','dx','iq','ht') or p_idempotency_key is null then
    raise exception 'Некорректная характеристика' using errcode = '22023';
  end if;

  insert into public.character_attribute_purchase_operations(actor_id,idempotency_key,character_id,attribute)
  values (auth.uid(),p_idempotency_key,p_character_id,p_attribute)
  on conflict (actor_id,idempotency_key) do nothing;
  select * into v_operation from public.character_attribute_purchase_operations
  where actor_id = auth.uid() and idempotency_key = p_idempotency_key
  for update;
  if not found or v_operation.character_id <> p_character_id or v_operation.attribute <> p_attribute or v_operation.direction <> 1 then
    raise exception 'Ключ повтора уже использован для другой покупки' using errcode = '22023';
  end if;
  if v_operation.result is not null then
    return v_operation.result;
  end if;

  select * into v_character from public.characters
  where id = p_character_id and archived_at is null for update;
  if not found or v_character.owner_id <> auth.uid() or not app.is_member(v_character.campaign_id) then
    raise exception 'Только владелец персонажа может купить характеристику' using errcode = '42501';
  end if;

  v_cost := case when p_attribute in ('st','ht') then 10 else 20 end;
  v_old_attributes := v_character.data->'attributes';
  if jsonb_typeof(v_old_attributes) is distinct from 'object'
    or jsonb_typeof(v_old_attributes->p_attribute) is distinct from 'number' then
    raise exception 'Исходное значение характеристики некорректно' using errcode = '22023';
  end if;
  v_attribute_numeric := (v_old_attributes->>p_attribute)::numeric;
  if v_attribute_numeric <> trunc(v_attribute_numeric)
    or v_attribute_numeric < -2147483648 or v_attribute_numeric >= 2147483647 then
    raise exception 'Исходное значение характеристики вне допустимого целочисленного диапазона' using errcode = '22003';
  end if;
  v_old_value := v_attribute_numeric::integer;
  v_new_value := v_old_value + 1;

  select coalesce(sum(delta),0) into v_balance
  from public.character_point_ledger where character_id = p_character_id;
  if v_balance < v_cost then
    raise exception 'Недостаточно CP: требуется %, доступно %',v_cost,v_balance using errcode = '22023';
  end if;

  v_new_attributes := jsonb_set(v_old_attributes, array[p_attribute], to_jsonb(v_new_value), false);
  insert into public.character_attribute_write_permits(
    transaction_id,character_id,actor_id,expected_old_attributes,expected_new_attributes
  ) values (txid_current(),p_character_id,auth.uid(),v_old_attributes,v_new_attributes);

  update public.characters
  set data = jsonb_set(data,'{attributes}',v_new_attributes,false),
      version = version + 1, updated_at = now()
  where id = p_character_id;

  delete from public.character_attribute_write_permits
  where transaction_id = txid_current() and character_id = p_character_id and actor_id = auth.uid();

  insert into public.character_point_ledger(
    campaign_id,character_id,actor_id,entry_type,category,delta,description
  ) values (
    v_character.campaign_id,p_character_id,auth.uid(),'spend','attributes',-v_cost,
    'Повышение ' || upper(p_attribute) || ' с ' || v_old_value || ' до ' || v_new_value
  );

  select s.id into v_session_id from public.game_sessions s
  where s.campaign_id = v_character.campaign_id and s.status = 'active'
  order by s.started_at desc limit 1;

  if v_session_id is not null then
    insert into public.session_events(session_id,character_id,actor_id,event_type,event_data,snapshot)
    values (v_session_id,p_character_id,auth.uid(),'attribute_purchased',
      jsonb_build_object('attribute',p_attribute,'previous_value',v_old_value,'new_value',v_new_value,'cost',v_cost),
      jsonb_build_object('character_name',v_character.name));
  end if;

    insert into public.campaign_notifications(campaign_id,recipient_id,actor_id,notification_type,payload)
    select v_character.campaign_id,m.user_id,auth.uid(),'attribute_purchased',
      jsonb_build_object('character_id',p_character_id,'character_name',v_character.name,
        'attribute',p_attribute,'previous_value',v_old_value,'new_value',v_new_value,'cost',v_cost)
    from public.campaign_members m
    where m.campaign_id = v_character.campaign_id and m.removed_at is null
      and m.role in ('owner','gm') and m.user_id <> auth.uid();
    get diagnostics v_notification_count = row_count;

  v_result := jsonb_build_object('character_id',p_character_id,'attribute',p_attribute,
    'previous_value',v_old_value,'new_value',v_new_value,'cost',v_cost,
    'available',v_balance-v_cost,'notification_count',v_notification_count,
    'session_event_created',v_session_id is not null);
  update public.character_attribute_purchase_operations
  set result = v_result
  where actor_id = auth.uid() and idempotency_key = p_idempotency_key;
  return v_result;
end
$purchase$;

create or replace function public.adjust_character_attribute(
  p_character_id uuid, p_attribute text, p_direction integer, p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $adjust$
declare
  v_character public.characters%rowtype;
  v_operation public.character_attribute_purchase_operations%rowtype;
  v_old_attributes jsonb;
  v_new_attributes jsonb;
  v_old_value integer;
  v_new_value integer;
  v_numeric numeric;
  v_session_id uuid;
  v_notification_count integer := 0;
  v_result jsonb;
begin
  if p_direction = 1 then
    return public.purchase_character_attribute(p_character_id,p_attribute,p_idempotency_key);
  end if;
  if auth.uid() is null or p_direction <> -1 or p_attribute not in ('st','dx','iq','ht') or p_idempotency_key is null then
    raise exception 'Некорректная операция изменения характеристики' using errcode='22023';
  end if;

  insert into public.character_attribute_purchase_operations(actor_id,idempotency_key,character_id,attribute,direction)
  values(auth.uid(),p_idempotency_key,p_character_id,p_attribute,-1)
  on conflict(actor_id,idempotency_key) do nothing;
  select * into v_operation from public.character_attribute_purchase_operations
   where actor_id=auth.uid() and idempotency_key=p_idempotency_key for update;
  if not found or v_operation.character_id<>p_character_id or v_operation.attribute<>p_attribute or v_operation.direction<>-1 then
    raise exception 'Ключ повтора уже использован для другой операции' using errcode='22023';
  end if;
  if v_operation.result is not null then return v_operation.result; end if;

  select * into v_character from public.characters
   where id=p_character_id and archived_at is null for update;
  if not found or v_character.owner_id<>auth.uid() or not app.is_member(v_character.campaign_id) then
    raise exception 'Только владелец персонажа может менять характеристику' using errcode='42501';
  end if;
  v_old_attributes:=v_character.data->'attributes';
  if jsonb_typeof(v_old_attributes) is distinct from 'object'
    or jsonb_typeof(v_old_attributes->p_attribute) is distinct from 'number' then
    raise exception 'Исходное значение характеристики некорректно' using errcode='22023';
  end if;
  v_numeric:=(v_old_attributes->>p_attribute)::numeric;
  if v_numeric<>trunc(v_numeric) or v_numeric<=-2147483648 or v_numeric>2147483647 then
    raise exception 'Исходное значение характеристики вне допустимого диапазона' using errcode='22003';
  end if;
  v_old_value:=v_numeric::integer;
  v_new_value:=v_old_value-1;
  v_new_attributes:=jsonb_set(v_old_attributes,array[p_attribute],to_jsonb(v_new_value),false);
  insert into public.character_attribute_write_permits(
    transaction_id,character_id,actor_id,expected_old_attributes,expected_new_attributes
  ) values(txid_current(),p_character_id,auth.uid(),v_old_attributes,v_new_attributes);
  update public.characters set data=jsonb_set(data,'{attributes}',v_new_attributes,false),
    version=version+1,updated_at=now() where id=p_character_id;
  delete from public.character_attribute_write_permits
   where transaction_id=txid_current() and character_id=p_character_id and actor_id=auth.uid();

  if p_attribute='st' then
    update public.character_states set current_hp=least(current_hp,
      v_new_value+coalesce((v_character.data#>>'{secondary_adjustments,hp}')::integer,0)
        +coalesce((v_character.data#>>'{secondary_manual_adjustments,hp}')::integer,0)),
      version=version+1,updated_at=now() where character_id=p_character_id;
  elsif p_attribute='ht' then
    update public.character_states set current_fp=least(current_fp,
      v_new_value+coalesce((v_character.data#>>'{secondary_adjustments,fp}')::integer,0)
        +coalesce((v_character.data#>>'{secondary_manual_adjustments,fp}')::integer,0)),
      version=version+1,updated_at=now() where character_id=p_character_id;
  end if;

  select s.id into v_session_id from public.game_sessions s
   where s.campaign_id=v_character.campaign_id and s.status='active'
   order by s.started_at desc limit 1;
  if v_session_id is not null then
    insert into public.session_events(session_id,character_id,actor_id,event_type,event_data,snapshot)
    values(v_session_id,p_character_id,auth.uid(),'attribute_decreased',
      jsonb_build_object('attribute',p_attribute,'previous_value',v_old_value,'new_value',v_new_value,'cost',0),
      jsonb_build_object('character_name',v_character.name));
  end if;
  insert into public.campaign_notifications(campaign_id,recipient_id,actor_id,notification_type,payload)
  select v_character.campaign_id,m.user_id,auth.uid(),'character_progression_changed',
    jsonb_build_object('kind','attribute','character_id',p_character_id,'character_name',v_character.name,
      'key',p_attribute,'previous_value',v_old_value,'new_value',v_new_value,'cost',0,'refunded',0)
  from public.campaign_members m
  where m.campaign_id=v_character.campaign_id and m.removed_at is null
    and m.role in ('owner','gm') and m.user_id<>auth.uid();
  get diagnostics v_notification_count=row_count;
  v_result:=jsonb_build_object('character_id',p_character_id,'attribute',p_attribute,
    'previous_value',v_old_value,'new_value',v_new_value,'cost',0,'refunded',0,
    'available',(select coalesce(sum(delta),0) from public.character_point_ledger where character_id=p_character_id),
    'notification_count',v_notification_count,'session_event_created',v_session_id is not null);
  update public.character_attribute_purchase_operations set result=v_result
   where actor_id=auth.uid() and idempotency_key=p_idempotency_key;
  return v_result;
end
$adjust$;

create table public.character_secondary_adjustment_operations (
  actor_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  stat_key text not null check (stat_key in ('hp','fp','will','per','basicSpeed','basicMove')),
  direction smallint not null check (direction in (-1,1)),
  result jsonb,
  created_at timestamptz not null default now(),
  primary key(actor_id,idempotency_key)
);
alter table public.character_secondary_adjustment_operations enable row level security;
revoke all on public.character_secondary_adjustment_operations from public,anon,authenticated;
grant all on public.character_secondary_adjustment_operations to service_role;

create or replace function public.adjust_secondary_characteristic(
  p_character_id uuid, p_stat_key text, p_direction integer, p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $secondary$
declare
  v_character public.characters%rowtype;
  v_operation public.character_secondary_adjustment_operations%rowtype;
  v_old_adjustments jsonb;
  v_new_adjustments jsonb;
  v_old_adjustment numeric;
  v_new_adjustment numeric;
  v_manual numeric;
  v_step numeric;
  v_cost integer;
  v_balance bigint;
  v_old_value numeric;
  v_new_value numeric;
  v_session_id uuid;
  v_notification_count integer := 0;
  v_result jsonb;
begin
  if auth.uid() is null or p_stat_key not in ('hp','fp','will','per','basicSpeed','basicMove')
    or p_direction not in (-1,1) or p_idempotency_key is null then
    raise exception 'Некорректная операция изменения вторичной характеристики' using errcode='22023';
  end if;
  insert into public.character_secondary_adjustment_operations(actor_id,idempotency_key,character_id,stat_key,direction)
  values(auth.uid(),p_idempotency_key,p_character_id,p_stat_key,p_direction)
  on conflict(actor_id,idempotency_key) do nothing;
  select * into v_operation from public.character_secondary_adjustment_operations
   where actor_id=auth.uid() and idempotency_key=p_idempotency_key for update;
  if not found or v_operation.character_id<>p_character_id or v_operation.stat_key<>p_stat_key
    or v_operation.direction<>p_direction then
    raise exception 'Ключ повтора уже использован для другой операции' using errcode='22023';
  end if;
  if v_operation.result is not null then return v_operation.result; end if;

  select * into v_character from public.characters
   where id=p_character_id and archived_at is null for update;
  if not found or v_character.owner_id<>auth.uid() or not app.is_member(v_character.campaign_id) then
    raise exception 'Только владелец персонажа может менять вторичную характеристику' using errcode='42501';
  end if;
  v_old_adjustments:=coalesce(v_character.data->'secondary_adjustments','{}'::jsonb);
  if jsonb_typeof(v_old_adjustments)='null' then v_old_adjustments:='{}'::jsonb; end if;
  if jsonb_typeof(v_old_adjustments)<>'object' then
    raise exception 'Некорректные вторичные корректировки' using errcode='22023';
  end if;
  v_old_adjustment:=coalesce((v_old_adjustments->>p_stat_key)::numeric,0);
  v_step:=case when p_stat_key='basicSpeed' then 0.25 else 1 end;
  v_cost:=case p_stat_key when 'hp' then 2 when 'fp' then 3 else 5 end;
  v_new_adjustment:=v_old_adjustment+(v_step*p_direction);
  if abs(v_new_adjustment)>100000 then
    raise exception 'Значение вторичной характеристики вне допустимого диапазона' using errcode='22003';
  end if;
  select coalesce(sum(delta),0) into v_balance from public.character_point_ledger where character_id=p_character_id;
  if p_direction=1 and v_balance<v_cost then
    raise exception 'Недостаточно CP: требуется %, доступно %',v_cost,v_balance using errcode='22023';
  end if;
  v_manual:=coalesce((v_character.data#>>array['secondary_manual_adjustments',p_stat_key])::numeric,0);
  v_old_value:=case p_stat_key
    when 'hp' then (v_character.data#>>'{attributes,st}')::numeric+v_old_adjustment+v_manual
    when 'fp' then (v_character.data#>>'{attributes,ht}')::numeric+v_old_adjustment+v_manual
    when 'will' then (v_character.data#>>'{attributes,iq}')::numeric+v_old_adjustment+v_manual
    when 'per' then (v_character.data#>>'{attributes,iq}')::numeric+v_old_adjustment+v_manual
    when 'basicSpeed' then ((v_character.data#>>'{attributes,ht}')::numeric+(v_character.data#>>'{attributes,dx}')::numeric)/4+v_old_adjustment+v_manual
    when 'basicMove' then floor(
      ((v_character.data#>>'{attributes,ht}')::numeric+(v_character.data#>>'{attributes,dx}')::numeric)/4
      +coalesce((v_character.data#>>'{secondary_adjustments,basicSpeed}')::numeric,0)
      +coalesce((v_character.data#>>'{secondary_manual_adjustments,basicSpeed}')::numeric,0)
    )+v_old_adjustment+v_manual
  end;
  v_new_value:=case p_stat_key
    when 'hp' then (v_character.data#>>'{attributes,st}')::numeric+v_new_adjustment+v_manual
    when 'fp' then (v_character.data#>>'{attributes,ht}')::numeric+v_new_adjustment+v_manual
    when 'will' then (v_character.data#>>'{attributes,iq}')::numeric+v_new_adjustment+v_manual
    when 'per' then (v_character.data#>>'{attributes,iq}')::numeric+v_new_adjustment+v_manual
    when 'basicSpeed' then ((v_character.data#>>'{attributes,ht}')::numeric+(v_character.data#>>'{attributes,dx}')::numeric)/4+v_new_adjustment+v_manual
    when 'basicMove' then floor(
      ((v_character.data#>>'{attributes,ht}')::numeric+(v_character.data#>>'{attributes,dx}')::numeric)/4
      +coalesce((v_character.data#>>'{secondary_adjustments,basicSpeed}')::numeric,0)
      +coalesce((v_character.data#>>'{secondary_manual_adjustments,basicSpeed}')::numeric,0)
    )+v_new_adjustment+v_manual
  end;
  v_new_adjustments:=jsonb_set(v_old_adjustments,array[p_stat_key],to_jsonb(v_new_adjustment),true);
  insert into public.character_secondary_write_permits(
    transaction_id,character_id,actor_id,expected_old_adjustments,expected_new_adjustments
  ) values(txid_current(),p_character_id,auth.uid(),v_old_adjustments,v_new_adjustments);
  update public.characters set data=jsonb_set(data,'{secondary_adjustments}',v_new_adjustments,true),
    version=version+1,updated_at=now() where id=p_character_id;
  delete from public.character_secondary_write_permits
   where transaction_id=txid_current() and character_id=p_character_id and actor_id=auth.uid();

  if p_stat_key='hp' then
    update public.character_states set current_hp=least(current_hp,
      (v_character.data#>>'{attributes,st}')::integer+v_new_adjustment+v_manual),
      version=version+1,updated_at=now() where character_id=p_character_id;
  elsif p_stat_key='fp' then
    update public.character_states set current_fp=least(current_fp,
      (v_character.data#>>'{attributes,ht}')::integer+v_new_adjustment+v_manual),
      version=version+1,updated_at=now() where character_id=p_character_id;
  end if;

  if p_direction=1 then
    insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
    values(v_character.campaign_id,p_character_id,auth.uid(),'spend','secondary',-v_cost,
      'Повышение вторичной характеристики '||p_stat_key||' с '||v_old_value||' до '||v_new_value);
  end if;
  select s.id into v_session_id from public.game_sessions s
   where s.campaign_id=v_character.campaign_id and s.status='active'
   order by s.started_at desc limit 1;
  if v_session_id is not null then
    insert into public.session_events(session_id,character_id,actor_id,event_type,event_data,snapshot)
    values(v_session_id,p_character_id,auth.uid(),'secondary_adjusted',
      jsonb_build_object('key',p_stat_key,'direction',p_direction,'previous_value',v_old_value,
        'new_value',v_new_value,'cost',case when p_direction=1 then v_cost else 0 end),
      jsonb_build_object('character_name',v_character.name));
  end if;
  insert into public.campaign_notifications(campaign_id,recipient_id,actor_id,notification_type,payload)
  select v_character.campaign_id,m.user_id,auth.uid(),'character_progression_changed',
    jsonb_build_object('kind','secondary','character_id',p_character_id,'character_name',v_character.name,
      'key',p_stat_key,'direction',p_direction,'previous_value',v_old_value,'new_value',v_new_value,
      'cost',case when p_direction=1 then v_cost else 0 end,'refunded',0)
  from public.campaign_members m
  where m.campaign_id=v_character.campaign_id and m.removed_at is null
    and m.role in ('owner','gm') and m.user_id<>auth.uid();
  get diagnostics v_notification_count=row_count;
  v_result:=jsonb_build_object('character_id',p_character_id,'key',p_stat_key,'direction',p_direction,
    'previous_value',v_old_value,'new_value',v_new_value,
    'cost',case when p_direction=1 then v_cost else 0 end,'refunded',0,
    'available',v_balance-case when p_direction=1 then v_cost else 0 end,
    'notification_count',v_notification_count,'session_event_created',v_session_id is not null);
  update public.character_secondary_adjustment_operations set result=v_result
   where actor_id=auth.uid() and idempotency_key=p_idempotency_key;
  return v_result;
end
$secondary$;

-- Legacy requests are closed, not approved or charged. Their rows remain as history.
alter table public.character_advancement_requests
  drop constraint if exists character_advancement_requests_status_check;
alter table public.character_advancement_requests
  add constraint character_advancement_requests_status_check
  check (status in ('pending','approved','rejected','cancelled'));
update public.character_advancement_requests
   set status='cancelled',reviewed_at=coalesce(reviewed_at,now())
 where status='pending';

-- Remove the campaign-level approval/disabled policy system and obsolete request RPCs.
drop function if exists public.get_campaign_advancement_policy(uuid);
drop function if exists public.set_campaign_advancement_policy(uuid,jsonb);
drop function if exists public.list_campaign_secondary_advancement_requests(uuid);
drop function if exists public.list_character_secondary_advancement_requests(uuid);
drop function if exists public.request_secondary_character_advancement(uuid,text);
drop function if exists public.review_secondary_character_advancement(uuid,boolean);
drop function if exists public.list_character_advancement_requests(uuid);
drop function if exists public.request_character_advancement(uuid,text,integer,text);
drop function if exists public.review_character_advancement(uuid,boolean);
drop function if exists public.purchase_secondary_adjustment(uuid,text,integer);
drop table if exists public.campaign_advancement_settings;

revoke all on function public.purchase_character_attribute(uuid,text,uuid) from public,anon;
revoke all on function public.adjust_character_attribute(uuid,text,integer,uuid) from public,anon;
revoke all on function public.adjust_secondary_characteristic(uuid,text,integer,uuid) from public,anon;
grant execute on function public.purchase_character_attribute(uuid,text,uuid) to authenticated,service_role;
grant execute on function public.adjust_character_attribute(uuid,text,integer,uuid) to authenticated,service_role;
grant execute on function public.adjust_secondary_characteristic(uuid,text,integer,uuid) to authenticated,service_role;

-- The BEFORE UPDATE trigger owns version/timestamp changes. Run it as its trusted
-- owner so authenticated users do not need direct UPDATE grants on protected columns.
create or replace function public.bump_character_version()
returns trigger language plpgsql security definer set search_path = ''
as $bump$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end
$bump$;
revoke all on function public.bump_character_version() from public,anon,authenticated;
grant execute on function public.bump_character_version() to service_role;

-- Preserve the narrow character-sheet update contract; version/updated_at stay protected.
grant update (name,concept,data) on public.characters to authenticated;

commit;
