-- 0032: protect owner character progression data and align secondary calculations/privacy.
-- Append-only migration. Existing character records and CP ledger entries are preserved.

begin;

-- Owners may create their character with base attributes, but cannot seed free
-- secondary improvements. Once created, base attributes are GM-managed; players
-- must use the approved advancement flow for secondary characteristics.
create or replace function public.guard_owner_character_progression_data()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_field text;
  v_key text;
  v_value jsonb;
  v_old_adjustments jsonb;
  v_new_adjustments jsonb;
  v_old_value jsonb;
  v_new_value jsonb;
begin
  if auth.uid() is null
    or auth.uid() is distinct from new.owner_id
    or app.has_permission(new.campaign_id, 'character.manage') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    foreach v_field in array array['secondary_adjustments', 'secondary_manual_adjustments'] loop
      v_new_adjustments := coalesce(new.data->v_field, '{}'::jsonb);
      if jsonb_typeof(v_new_adjustments) = 'null' then
        v_new_adjustments := '{}'::jsonb;
      end if;
      if jsonb_typeof(v_new_adjustments) is distinct from 'object' then
        raise exception 'Игрок не может задавать вторичные корректировки при создании персонажа'
          using errcode = '42501';
      end if;

      for v_key, v_value in
        select key, value from jsonb_each(v_new_adjustments)
      loop
        if v_key not in ('hp', 'fp', 'will', 'per', 'basicSpeed', 'basicMove')
          or jsonb_typeof(v_value) is distinct from 'number'
          or v_value <> '0'::jsonb then
          raise exception 'Игрок не может задавать вторичные корректировки при создании персонажа'
            using errcode = '42501';
        end if;
      end loop;
    end loop;

    return new;
  end if;

  if new.data->'attributes' is distinct from old.data->'attributes' then
    raise exception 'Базовые характеристики существующего персонажа может менять только мастер'
      using errcode = '42501';
  end if;

  -- Treat omitted fields and explicit zero defaults identically, preserving
  -- normal saves that materialize zero-valued adjustment keys.
  foreach v_field in array array['secondary_adjustments', 'secondary_manual_adjustments'] loop
    v_old_adjustments := coalesce(old.data->v_field, '{}'::jsonb);
    v_new_adjustments := coalesce(new.data->v_field, '{}'::jsonb);
    if jsonb_typeof(v_old_adjustments) = 'null' then
      v_old_adjustments := '{}'::jsonb;
    end if;
    if jsonb_typeof(v_new_adjustments) = 'null' then
      v_new_adjustments := '{}'::jsonb;
    end if;

    if (v_old_adjustments - array['hp', 'fp', 'will', 'per', 'basicSpeed', 'basicMove'])
       is distinct from
       (v_new_adjustments - array['hp', 'fp', 'will', 'per', 'basicSpeed', 'basicMove']) then
      raise exception 'Вторичные корректировки доступны только через предусмотренные операции развития'
        using errcode = '42501';
    end if;

    foreach v_key in array array['hp', 'fp', 'will', 'per', 'basicSpeed', 'basicMove'] loop
      v_old_value := coalesce(v_old_adjustments->v_key, '0'::jsonb);
      v_new_value := coalesce(v_new_adjustments->v_key, '0'::jsonb);
      if v_old_value = 'null'::jsonb then v_old_value := '0'::jsonb; end if;
      if v_new_value = 'null'::jsonb then v_new_value := '0'::jsonb; end if;
      if v_old_value is distinct from v_new_value then
        raise exception 'Вторичные корректировки доступны только через предусмотренные операции развития'
          using errcode = '42501';
      end if;
    end loop;
  end loop;

  return new;
end
$$;

drop trigger if exists characters_guard_secondary_adjustments on public.characters;
drop function if exists public.guard_owner_secondary_adjustments();

create trigger characters_guard_progression_data
before insert or update of data on public.characters
for each row execute function public.guard_owner_character_progression_data();

revoke all on function public.guard_owner_character_progression_data()
  from public, anon, authenticated;
grant execute on function public.guard_owner_character_progression_data()
  to service_role;

-- Basic Move is floored after applying all Basic Speed adjustments, including
-- the GM's separate manual adjustment. This matches the JS rules engine.
create or replace function public.request_secondary_character_advancement(
  p_character_id uuid,
  p_stat_key text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_character public.characters%rowtype;
  v_adjustment numeric;
  v_manual_adjustment numeric;
  v_step numeric;
  v_cost integer;
  v_current_value numeric;
  v_requested_value numeric;
  v_balance integer;
  v_request public.character_advancement_requests%rowtype;
  v_description text;
  v_policy text;
begin
  if auth.uid() is null or p_stat_key is null or p_stat_key not in ('hp','fp','will','per','basicSpeed','basicMove') then
    raise exception 'Некорректная вторичная характеристика' using errcode='22023';
  end if;

  select * into v_character
    from public.characters
   where id=p_character_id and archived_at is null
   for update;
  if not found or v_character.owner_id<>auth.uid() then
    raise exception 'Только владелец персонажа может подать заявку' using errcode='42501';
  end if;

  select coalesce(policies->>'secondary','approval')
    into v_policy
    from public.campaign_advancement_settings
   where campaign_id=v_character.campaign_id;
  if v_policy='disabled' then
    raise exception 'Развитие вторичных характеристик отключено мастером' using errcode='42501';
  end if;

  v_adjustment:=coalesce((v_character.data#>>array['secondary_adjustments',p_stat_key])::numeric,0);
  v_manual_adjustment:=coalesce((v_character.data#>>array['secondary_manual_adjustments',p_stat_key])::numeric,0);
  v_step:=case when p_stat_key='basicSpeed' then 0.25 else 1 end;
  v_cost:=case p_stat_key
    when 'hp' then 2
    when 'fp' then 3
    else 5
  end;

  v_current_value:=case p_stat_key
    when 'hp' then (v_character.data#>>'{attributes,st}')::numeric + v_adjustment + v_manual_adjustment
    when 'fp' then (v_character.data#>>'{attributes,ht}')::numeric + v_adjustment + v_manual_adjustment
    when 'will' then (v_character.data#>>'{attributes,iq}')::numeric + v_adjustment + v_manual_adjustment
    when 'per' then (v_character.data#>>'{attributes,iq}')::numeric + v_adjustment + v_manual_adjustment
    when 'basicSpeed' then ((v_character.data#>>'{attributes,ht}')::numeric
      + (v_character.data#>>'{attributes,dx}')::numeric)/4 + v_adjustment + v_manual_adjustment
    when 'basicMove' then floor(
      ((v_character.data#>>'{attributes,ht}')::numeric
        + (v_character.data#>>'{attributes,dx}')::numeric)/4
      + coalesce((v_character.data#>>'{secondary_adjustments,basicSpeed}')::numeric,0)
      + coalesce((v_character.data#>>'{secondary_manual_adjustments,basicSpeed}')::numeric,0)
    ) + v_adjustment + v_manual_adjustment
  end;
  if v_current_value is null then
    raise exception 'Не удалось рассчитать текущее значение характеристики' using errcode='22023';
  end if;
  v_requested_value:=v_current_value+v_step;
  v_balance:=0;
  select coalesce(sum(delta),0) into v_balance
    from public.character_point_ledger where character_id=p_character_id;
  if v_balance<v_cost then
    raise exception 'Недостаточно свободных очков персонажа: требуется % CP, доступно % CP',v_cost,v_balance
      using errcode='22023';
  end if;

  v_description:=case p_stat_key
    when 'hp' then 'HP'
    when 'fp' then 'FP'
    when 'will' then 'Воля'
    when 'per' then 'Восприятие'
    when 'basicSpeed' then 'Базовая скорость'
    when 'basicMove' then 'Перемещение'
  end;

  insert into public.character_advancement_requests(
    campaign_id,character_id,requester_id,category,cost,description,status,
    stat_key,previous_adjustment,requested_adjustment,previous_value,requested_value
  ) values (
    v_character.campaign_id,p_character_id,auth.uid(),'secondary',v_cost,
    'Повышение '||v_description||' с '||v_current_value||' до '||v_requested_value,
    'pending',p_stat_key,v_adjustment,v_adjustment+v_step,v_current_value,v_requested_value
  ) returning * into v_request;

  return jsonb_build_object(
    'id',v_request.id,'status',v_request.status,'stat_key',v_request.stat_key,
    'previous_value',v_request.previous_value,'requested_value',v_request.requested_value,
    'cost',v_request.cost,'available',v_balance
  );
exception
  when unique_violation then
    raise exception 'Для этой характеристики уже есть ожидающая заявка'
      using errcode='23505';
end
$$;

create or replace function public.review_secondary_character_advancement(
  p_request_id uuid,
  p_approve boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.character_advancement_requests%rowtype;
  v_character public.characters%rowtype;
  v_current_adjustment numeric;
  v_current_manual_adjustment numeric;
  v_current_value numeric;
  v_balance integer;
begin
  if auth.uid() is null or p_approve is null then
    raise exception 'Некорректное решение по заявке' using errcode='22023';
  end if;

  select * into v_request from public.character_advancement_requests
   where id=p_request_id and stat_key is not null
   for update;
  if not found or not app.has_permission(v_request.campaign_id,'character.manage') then
    raise exception 'Недостаточно прав или заявка не найдена' using errcode='42501';
  end if;
  if v_request.status<>'pending' then
    raise exception 'Заявка уже рассмотрена' using errcode='22023';
  end if;

  select * into v_character from public.characters
   where id=v_request.character_id and archived_at is null
   for update;
  if not found then
    raise exception 'Персонаж больше недоступен' using errcode='22023';
  end if;

  if p_approve then
    v_current_adjustment:=coalesce((v_character.data#>>array['secondary_adjustments',v_request.stat_key])::numeric,0);
    v_current_manual_adjustment:=coalesce((v_character.data#>>array['secondary_manual_adjustments',v_request.stat_key])::numeric,0);
    v_current_value:=case v_request.stat_key
      when 'hp' then (v_character.data#>>'{attributes,st}')::numeric + v_current_adjustment + v_current_manual_adjustment
      when 'fp' then (v_character.data#>>'{attributes,ht}')::numeric + v_current_adjustment + v_current_manual_adjustment
      when 'will' then (v_character.data#>>'{attributes,iq}')::numeric + v_current_adjustment + v_current_manual_adjustment
      when 'per' then (v_character.data#>>'{attributes,iq}')::numeric + v_current_adjustment + v_current_manual_adjustment
      when 'basicSpeed' then ((v_character.data#>>'{attributes,ht}')::numeric
        + (v_character.data#>>'{attributes,dx}')::numeric)/4 + v_current_adjustment + v_current_manual_adjustment
      when 'basicMove' then floor(
        ((v_character.data#>>'{attributes,ht}')::numeric
          + (v_character.data#>>'{attributes,dx}')::numeric)/4
        + coalesce((v_character.data#>>'{secondary_adjustments,basicSpeed}')::numeric,0)
        + coalesce((v_character.data#>>'{secondary_manual_adjustments,basicSpeed}')::numeric,0)
      ) + v_current_adjustment + v_current_manual_adjustment
    end;
    if v_current_adjustment is distinct from v_request.previous_adjustment
      or v_current_value is distinct from v_request.previous_value then
      raise exception 'Заявка устарела: характеристика персонажа изменилась. Игрок должен подать новую заявку.'
        using errcode='22023';
    end if;

    select coalesce(sum(delta),0) into v_balance
      from public.character_point_ledger where character_id=v_request.character_id;
    if v_balance<v_request.cost then
      raise exception 'Недостаточно свободных CP для одобрения заявки: доступно %, требуется %',v_balance,v_request.cost
        using errcode='22023';
    end if;

    update public.characters
       set data=jsonb_set(
         case when jsonb_typeof(data->'secondary_adjustments')='object'
           then data else jsonb_set(data,'{secondary_adjustments}','{}'::jsonb,true) end,
         array['secondary_adjustments',v_request.stat_key],
         to_jsonb(v_request.requested_adjustment),true
       )
     where id=v_character.id;

    insert into public.character_point_ledger(
      campaign_id,character_id,actor_id,entry_type,category,delta,description
    ) values (
      v_request.campaign_id,v_request.character_id,auth.uid(),'spend','secondary',
      -v_request.cost,v_request.description
    );
  end if;

  update public.character_advancement_requests
     set status=case when p_approve then 'approved' else 'rejected' end,
         reviewed_by=auth.uid(),reviewed_at=now()
   where id=v_request.id
   returning * into v_request;

  return jsonb_build_object('id',v_request.id,'status',v_request.status,
    'reviewed_at',v_request.reviewed_at,'cost',v_request.cost);
end
$$;

-- Hide progression adjustments whenever the base attributes section is hidden.
create or replace function public.get_character_sheet(p_character_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_character public.characters%rowtype;
  v_can_see_all boolean;
  v_data jsonb;
  v_general_visible boolean;
begin
  select c.* into v_character
    from public.characters c
   where c.id = p_character_id and c.archived_at is null;

  if not found or not app.is_member(v_character.campaign_id) then return null; end if;

  v_can_see_all := v_character.owner_id = auth.uid()
    or app.has_permission(v_character.campaign_id, 'character.manage');
  v_general_visible := v_can_see_all or v_character.visible_sections ->> 'general' = 'true';
  v_data := v_character.data;

  if not v_can_see_all then
    if v_character.visible_sections ->> 'general' = 'false' then v_data := v_data - 'background'; end if;
    if v_character.visible_sections ->> 'attributes' = 'false' then
      v_data := v_data - 'attributes' - 'secondary_adjustments' - 'secondary_manual_adjustments';
    end if;
    if v_character.visible_sections ->> 'skills' = 'false' then
      v_data := v_data - 'skills';
      if jsonb_typeof(v_data#>'{combat,quick_access}') = 'object' then
        v_data := jsonb_set(v_data, '{combat,quick_access}', (v_data#>'{combat,quick_access}') - 'skills');
      end if;
    end if;
    if v_character.visible_sections ->> 'advantages' = 'false' then v_data := v_data - 'advantages'; end if;
    if v_character.visible_sections ->> 'disadvantages' = 'false' then v_data := v_data - 'disadvantages'; end if;
    if v_character.visible_sections ->> 'combat' = 'false' then v_data := v_data - 'combat'; end if;
    if v_character.visible_sections ->> 'equipment' = 'false' then
      v_data := v_data - 'equipment';
      if jsonb_typeof(v_data#>'{combat,quick_access}') = 'object' then
        v_data := jsonb_set(v_data, '{combat,quick_access}', (v_data#>'{combat,quick_access}') - 'weapons');
      end if;
    end if;
    if v_character.visible_sections ->> 'notes' = 'false' then v_data := v_data - 'notes'; end if;
  end if;

  return jsonb_build_object(
    'id', v_character.id,
    'campaign_id', v_character.campaign_id,
    'owner_id', v_character.owner_id,
    'name', case when v_general_visible then v_character.name else 'Персонаж · личность скрыта' end,
    'concept', case when v_general_visible then v_character.concept else '' end,
    'data', v_data,
    'visible_sections', v_character.visible_sections,
    'version', v_character.version,
    'created_at', v_character.created_at,
    'updated_at', v_character.updated_at
  );
end
$$;

revoke all on function public.guard_owner_character_progression_data()
  from public, anon, authenticated;
grant execute on function public.request_secondary_character_advancement(uuid,text)
  to authenticated, service_role;
grant execute on function public.review_secondary_character_advancement(uuid,boolean)
  to authenticated, service_role;
revoke all on function public.request_secondary_character_advancement(uuid,text)
  from public, anon;
revoke all on function public.review_secondary_character_advancement(uuid,boolean)
  from public, anon;

commit;
