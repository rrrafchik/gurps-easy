-- 0034: immediate paid primary-attribute purchases with GM notifications.
begin;

create table public.character_attribute_write_permits (
  transaction_id bigint not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  expected_old_attributes jsonb not null,
  expected_new_attributes jsonb not null,
  primary key (transaction_id, character_id)
);
alter table public.character_attribute_write_permits enable row level security;
revoke all on public.character_attribute_write_permits from public, anon, authenticated;
grant all on public.character_attribute_write_permits to service_role;

create table public.character_attribute_purchase_operations (
  actor_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  attribute text not null check (attribute in ('st','dx','iq','ht')),
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key)
);
alter table public.character_attribute_purchase_operations enable row level security;
revoke all on public.character_attribute_purchase_operations from public, anon, authenticated;
grant all on public.character_attribute_purchase_operations to service_role;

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
        and p.character_id = new.id
        and p.actor_id = auth.uid()
        and p.expected_old_attributes = old.data->'attributes'
        and p.expected_new_attributes = new.data->'attributes'
    ) into v_permitted;
    if not v_permitted then
      raise exception 'Базовые характеристики можно менять только через покупку за CP или мастером'
        using errcode = '42501';
    end if;
  end if;

  foreach v_field in array array['secondary_adjustments', 'secondary_manual_adjustments'] loop
    v_old_adjustments := coalesce(old.data->v_field, '{}'::jsonb);
    v_new_adjustments := coalesce(new.data->v_field, '{}'::jsonb);
    if jsonb_typeof(v_old_adjustments) = 'null' then v_old_adjustments := '{}'::jsonb; end if;
    if jsonb_typeof(v_new_adjustments) = 'null' then v_new_adjustments := '{}'::jsonb; end if;
    if (v_old_adjustments - array['hp', 'fp', 'will', 'per', 'basicSpeed', 'basicMove'])
      is distinct from (v_new_adjustments - array['hp', 'fp', 'will', 'per', 'basicSpeed', 'basicMove']) then
      raise exception 'Вторичные корректировки доступны только через предусмотренные операции развития' using errcode = '42501';
    end if;
    foreach v_key in array array['hp', 'fp', 'will', 'per', 'basicSpeed', 'basicMove'] loop
      v_old_value := coalesce(v_old_adjustments->v_key, '0'::jsonb);
      v_new_value := coalesce(v_new_adjustments->v_key, '0'::jsonb);
      if v_old_value = 'null'::jsonb then v_old_value := '0'::jsonb; end if;
      if v_new_value = 'null'::jsonb then v_new_value := '0'::jsonb; end if;
      if v_old_value is distinct from v_new_value then
        raise exception 'Вторичные корректировки доступны только через предусмотренные операции развития' using errcode = '42501';
      end if;
    end loop;
  end loop;
  return new;
end
$$;

create table public.campaign_notifications (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  notification_type text not null check (notification_type = 'attribute_purchased'),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index campaign_notifications_recipient_idx
  on public.campaign_notifications(recipient_id, created_at desc) where read_at is null;
alter table public.campaign_notifications enable row level security;
revoke all on public.campaign_notifications from public, anon, authenticated;
grant all on public.campaign_notifications to service_role;

create or replace function public.purchase_character_attribute(p_character_id uuid, p_attribute text, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $purchase$
declare
  v_character public.characters%rowtype;
  v_policy text;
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
  if not found or v_operation.character_id <> p_character_id or v_operation.attribute <> p_attribute then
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

  select coalesce(s.policies->>'attributes','self') into v_policy
  from public.campaign_advancement_settings s where s.campaign_id = v_character.campaign_id;
  v_policy := coalesce(v_policy, 'self');
  if v_policy = 'disabled' then
    raise exception 'Покупка базовых характеристик отключена настройками кампании' using errcode = '42501';
  end if;
  if v_policy not in ('self','approval') then
    raise exception 'Некорректная политика развития характеристик' using errcode = '22023';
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
  set data = jsonb_set(data,'{attributes}',v_new_attributes,false)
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

  if v_policy = 'approval' then
    insert into public.campaign_notifications(campaign_id,recipient_id,actor_id,notification_type,payload)
    select v_character.campaign_id,m.user_id,auth.uid(),'attribute_purchased',
      jsonb_build_object('character_id',p_character_id,'character_name',v_character.name,
        'attribute',p_attribute,'previous_value',v_old_value,'new_value',v_new_value,'cost',v_cost)
    from public.campaign_members m
    where m.campaign_id = v_character.campaign_id and m.removed_at is null
      and m.role in ('owner','gm') and m.user_id <> auth.uid();
    get diagnostics v_notification_count = row_count;
  end if;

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

create or replace function public.list_campaign_notifications(p_campaign_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_member(p_campaign_id)
    or not app.has_permission(p_campaign_id,'character.manage') then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id',n.id,'type',n.notification_type,
      'payload',n.payload,'created_at',n.created_at,'read_at',n.read_at)
    order by n.created_at desc)
    from public.campaign_notifications n
    where n.campaign_id = p_campaign_id and n.recipient_id = auth.uid()
  ),'[]'::jsonb);
end
$$;

create or replace function public.mark_campaign_notification_read(p_notification_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.campaign_notifications n set read_at = coalesce(n.read_at,now())
  where n.id = p_notification_id and n.recipient_id = auth.uid()
    and app.is_member(n.campaign_id) and app.has_permission(n.campaign_id,'character.manage');
  return found;
end
$$;

revoke all on function public.purchase_character_attribute(uuid,text,uuid) from public,anon;
revoke all on function public.list_campaign_notifications(uuid) from public,anon;
revoke all on function public.mark_campaign_notification_read(uuid) from public,anon;
grant execute on function public.purchase_character_attribute(uuid,text,uuid) to authenticated,service_role;
grant execute on function public.list_campaign_notifications(uuid) to authenticated,service_role;
grant execute on function public.mark_campaign_notification_read(uuid) to authenticated,service_role;

commit;
