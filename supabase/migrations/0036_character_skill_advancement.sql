-- 0036: structured self-service skill advancement for GURPS 4e.
begin;

create table public.character_skill_write_permits (
  transaction_id bigint not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  expected_old_skills jsonb not null,
  expected_new_skills jsonb not null,
  primary key (transaction_id, character_id)
);
alter table public.character_skill_write_permits enable row level security;
revoke all on public.character_skill_write_permits from public, anon, authenticated;
grant all on public.character_skill_write_permits to service_role;

create table public.character_skill_adjustment_operations (
  actor_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  skill_id text not null,
  direction smallint not null check (direction in (-1,1)),
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key)
);
alter table public.character_skill_adjustment_operations enable row level security;
revoke all on public.character_skill_adjustment_operations from public, anon, authenticated;
grant all on public.character_skill_adjustment_operations to service_role;

create or replace function public.guard_owner_character_progression_data()
returns trigger language plpgsql security definer set search_path = ''
as $guard$
declare
  v_field text;
  v_key text;
  v_value jsonb;
  v_old_adjustments jsonb;
  v_new_adjustments jsonb;
  v_permitted boolean := false;
  v_skill_progression_changed boolean := false;
begin
  if auth.uid() is null then
    return new;
  end if;
  if auth.uid() is distinct from new.owner_id
    and not app.has_permission(new.campaign_id, 'character.manage') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if app.has_permission(new.campaign_id, 'character.manage') then
      if exists (
        select 1 from jsonb_array_elements(coalesce(new.data->'skills','[]'::jsonb)) as s(value)
        where (s.value->'points' is not null and s.value->'points' <> '0'::jsonb)
          or s.value->'progression_locked' = 'true'::jsonb
      ) then
        raise exception 'Начальные уровни навыков должны оплачиваться через CP' using errcode = '42501';
      end if;
      return new;
    end if;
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
    if exists (
      select 1 from jsonb_array_elements(coalesce(new.data->'skills','[]'::jsonb)) as s(value)
      where (s.value->'points' is not null and s.value->'points' <> '0'::jsonb)
        or s.value->'progression_locked' = 'true'::jsonb
    ) then
      raise exception 'Начальные уровни навыков должны оплачиваться через CP' using errcode = '42501';
    end if;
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

  v_old_adjustments := coalesce(old.data->'secondary_manual_adjustments', '{}'::jsonb);
  v_new_adjustments := coalesce(new.data->'secondary_manual_adjustments', '{}'::jsonb);
  if jsonb_typeof(v_old_adjustments) = 'null' then v_old_adjustments := '{}'::jsonb; end if;
  if jsonb_typeof(v_new_adjustments) = 'null' then v_new_adjustments := '{}'::jsonb; end if;
  if v_old_adjustments is distinct from v_new_adjustments then
    raise exception 'Ручные корректировки доступны только мастеру' using errcode = '42501';
  end if;

  if new.data->'skills' is distinct from old.data->'skills' then
    select exists (
      select 1
      from jsonb_array_elements(coalesce(old.data->'skills','[]'::jsonb)) as old_skill(value)
      join jsonb_array_elements(coalesce(new.data->'skills','[]'::jsonb)) as new_skill(value)
        on old_skill.value->>'id' = new_skill.value->>'id'
      where (
        coalesce(old_skill.value->'difficulty','null'::jsonb) is distinct from coalesce(new_skill.value->'difficulty','null'::jsonb)
        or coalesce(old_skill.value->'attribute','null'::jsonb) is distinct from coalesce(new_skill.value->'attribute','null'::jsonb)
        or coalesce(old_skill.value->'points','0'::jsonb) is distinct from coalesce(new_skill.value->'points','0'::jsonb)
        or coalesce(old_skill.value->'progression_locked','false'::jsonb) is distinct from coalesce(new_skill.value->'progression_locked','false'::jsonb)
      )
      and (
        coalesce(old_skill.value->'points','0'::jsonb) <> '0'::jsonb
        or coalesce(new_skill.value->'points','0'::jsonb) <> '0'::jsonb
        or coalesce(old_skill.value->'progression_locked','false'::jsonb) = 'true'::jsonb
        or coalesce(new_skill.value->'progression_locked','false'::jsonb) = 'true'::jsonb
      )
    ) or exists (
      select 1
      from jsonb_array_elements(coalesce(new.data->'skills','[]'::jsonb)) as new_skill(value)
      where coalesce(new_skill.value->'points','0'::jsonb) <> '0'::jsonb
        or new_skill.value->'progression_locked' = 'true'::jsonb
        and not exists (
          select 1 from jsonb_array_elements(coalesce(old.data->'skills','[]'::jsonb)) as old_skill(value)
          where old_skill.value->>'id' = new_skill.value->>'id'
        )
    ) into v_skill_progression_changed;

    if v_skill_progression_changed then
      select exists (
        select 1 from public.character_skill_write_permits p
        where p.transaction_id = txid_current()
          and p.character_id = new.id and p.actor_id = auth.uid()
          and p.expected_old_skills = coalesce(old.data->'skills','[]'::jsonb)
          and p.expected_new_skills = coalesce(new.data->'skills','[]'::jsonb)
      ) into v_permitted;
      if not v_permitted then
        raise exception 'Уровень навыка можно менять только через CP-развитие' using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end
$guard$;

create or replace function public.adjust_character_skill(
  p_character_id uuid,
  p_skill_id text,
  p_direction integer,
  p_difficulty text,
  p_attribute text,
  p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $skill$
declare
  v_character public.characters%rowtype;
  v_operation public.character_skill_adjustment_operations%rowtype;
  v_skills jsonb;
  v_old_skills jsonb;
  v_new_skills jsonb;
  v_skill jsonb;
  v_index integer;
  v_difficulty text;
  v_attribute text;
  v_points integer;
  v_new_points integer;
  v_cost integer := 0;
  v_balance bigint;
  v_base_relative integer;
  v_controlling_attribute integer;
  v_offset integer;
  v_previous_level integer;
  v_new_level integer;
  v_session_id uuid;
  v_notification_count integer := 0;
  v_result jsonb;
begin
  if auth.uid() is null or p_character_id is null or p_skill_id is null or length(trim(p_skill_id)) not between 1 and 100
    or p_direction is null or p_direction not in (-1,1)
    or p_difficulty is null or p_difficulty not in ('easy','average','hard','very_hard')
    or p_attribute is null or p_attribute not in ('st','dx','iq','ht','will','per') or p_idempotency_key is null then
    raise exception 'Некорректная операция развития навыка' using errcode = '22023';
  end if;

  insert into public.character_skill_adjustment_operations(
    actor_id,idempotency_key,character_id,skill_id,direction
  ) values(auth.uid(),p_idempotency_key,p_character_id,p_skill_id,p_direction)
  on conflict(actor_id,idempotency_key) do nothing;
  select * into v_operation from public.character_skill_adjustment_operations
   where actor_id=auth.uid() and idempotency_key=p_idempotency_key for update;
  if not found or v_operation.character_id<>p_character_id or v_operation.skill_id<>p_skill_id
    or v_operation.direction<>p_direction then
    raise exception 'Ключ повтора уже использован для другой операции' using errcode='22023';
  end if;
  if v_operation.result is not null then return v_operation.result; end if;

  select * into v_character from public.characters
   where id=p_character_id and archived_at is null for update;
  if not found or v_character.owner_id<>auth.uid() or not app.is_member(v_character.campaign_id) then
    raise exception 'Только владелец персонажа может развивать навык' using errcode='42501';
  end if;

  v_old_skills:=coalesce(v_character.data->'skills','[]'::jsonb);
  if jsonb_typeof(v_old_skills)<>'array' then
    raise exception 'Список навыков персонажа некорректен' using errcode='22023';
  end if;
  select (ordinality-1)::integer, value into v_index,v_skill
  from jsonb_array_elements(v_old_skills) with ordinality
  where value->>'id'=p_skill_id;
  if v_skill is null then
    raise exception 'Навык не найден. Сначала сохраните его в листе персонажа.' using errcode='22023';
  end if;

  v_points:=coalesce((v_skill->>'points')::integer,0);
  v_difficulty:=coalesce(v_skill->>'difficulty',p_difficulty);
  v_attribute:=coalesce(v_skill->>'attribute',p_attribute);
  if v_difficulty not in ('easy','average','hard','very_hard') or v_attribute not in ('st','dx','iq','ht','will','per') then
    raise exception 'Укажите сложность и базовую характеристику навыка' using errcode='22023';
  end if;
  if (v_skill->>'difficulty') is not null and v_skill->>'difficulty'<>p_difficulty
    or (v_skill->>'attribute') is not null and v_skill->>'attribute'<>p_attribute then
    raise exception 'Сложность и базовую характеристику навыка нельзя менять после его настройки' using errcode='22023';
  end if;
  if v_points<0 or v_points>10000
    or (v_points<>0 and v_points<>1 and v_points<>2 and v_points<>4
      and (v_points<8 or (v_points-8)%4<>0)) then
    raise exception 'Текущее количество CP навыка некорректно' using errcode='22023';
  end if;
  if v_points>0 and v_skill->'progression_locked' is distinct from 'true'::jsonb then
    raise exception 'Существующий уровень навыка не подтверждён серверной покупкой; обратитесь к мастеру' using errcode='22023';
  end if;

  if p_direction=1 then
    v_new_points:=case v_points when 0 then 1 when 1 then 2 when 2 then 4 when 4 then 8 else v_points+4 end;
    v_cost:=v_new_points-v_points;
  else
    if v_points=0 then raise exception 'У навыка ещё нет оплаченного уровня' using errcode='22023'; end if;
    v_new_points:=case v_points when 1 then 0 when 2 then 1 when 4 then 2 when 8 then 4 else v_points-4 end;
  end if;
  if v_new_points>10000 then raise exception 'Уровень навыка превышает допустимый предел' using errcode='22003'; end if;

  select coalesce(sum(delta),0) into v_balance
  from public.character_point_ledger where character_id=p_character_id;
  if p_direction=1 and v_balance<v_cost then
    raise exception 'Недостаточно CP: требуется %, доступно %',v_cost,v_balance using errcode='22023';
  end if;

  v_base_relative:=case v_difficulty when 'easy' then 0 when 'average' then -1 when 'hard' then -2 else -3 end;
  v_controlling_attribute:=case v_attribute
    when 'st' then (v_character.data#>>'{attributes,st}')::integer
    when 'dx' then (v_character.data#>>'{attributes,dx}')::integer
    when 'iq' then (v_character.data#>>'{attributes,iq}')::integer
    when 'ht' then (v_character.data#>>'{attributes,ht}')::integer
    when 'will' then (v_character.data#>>'{attributes,iq}')::integer
      +coalesce((v_character.data#>>'{secondary_adjustments,will}')::integer,0)
      +coalesce((v_character.data#>>'{secondary_manual_adjustments,will}')::integer,0)
    when 'per' then (v_character.data#>>'{attributes,iq}')::integer
      +coalesce((v_character.data#>>'{secondary_adjustments,per}')::integer,0)
      +coalesce((v_character.data#>>'{secondary_manual_adjustments,per}')::integer,0)
  end;
  v_previous_level:=null;
  if v_points>0 then
    v_offset:=case v_points when 1 then 0 when 2 then 1 when 4 then 2 else 3+(v_points-8)/4 end;
    v_previous_level:=v_controlling_attribute+v_base_relative+v_offset;
  end if;
  v_new_level:=null;
  if v_new_points>0 then
    v_offset:=case v_new_points when 1 then 0 when 2 then 1 when 4 then 2 else 3+(v_new_points-8)/4 end;
    v_new_level:=(v_character.data#>>array['attributes',v_attribute])::integer+v_base_relative+v_offset;
  end if;

  v_skill:=jsonb_set(v_skill,'{difficulty}',to_jsonb(v_difficulty),true);
  v_skill:=jsonb_set(v_skill,'{attribute}',to_jsonb(v_attribute),true);
  v_skill:=jsonb_set(v_skill,'{points}',to_jsonb(v_new_points),true);
  v_skill:=jsonb_set(v_skill,'{progression_locked}','true'::jsonb,true);
  v_new_skills:=jsonb_set(v_old_skills,array[v_index::text],v_skill,false);
  insert into public.character_skill_write_permits(
    transaction_id,character_id,actor_id,expected_old_skills,expected_new_skills
  ) values(txid_current(),p_character_id,auth.uid(),v_old_skills,v_new_skills);
  update public.characters set data=jsonb_set(data,'{skills}',v_new_skills,true),
    version=version+1,updated_at=now() where id=p_character_id;
  delete from public.character_skill_write_permits
   where transaction_id=txid_current() and character_id=p_character_id and actor_id=auth.uid();

  if p_direction=1 then
    insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
    values(v_character.campaign_id,p_character_id,auth.uid(),'spend','skills',-v_cost,
      'Развитие навыка «'||coalesce(v_skill->>'name','без названия')||'» до уровня '||v_new_level);
  end if;

  select s.id into v_session_id from public.game_sessions s
   where s.campaign_id=v_character.campaign_id and s.status='active'
   order by s.started_at desc limit 1;
  if v_session_id is not null then
    insert into public.session_events(session_id,character_id,actor_id,event_type,event_data,snapshot)
    values(v_session_id,p_character_id,auth.uid(),'skill_adjusted',
      jsonb_build_object('skill_id',p_skill_id,'skill_name',v_skill->>'name',
        'difficulty',v_difficulty,'attribute',v_attribute,'previous_points',v_points,
        'new_points',v_new_points,'previous_level',v_previous_level,'new_level',v_new_level,
        'direction',p_direction,'cost',v_cost),
      jsonb_build_object('character_name',v_character.name));
  end if;

  insert into public.campaign_notifications(campaign_id,recipient_id,actor_id,notification_type,payload)
  select v_character.campaign_id,m.user_id,auth.uid(),'character_progression_changed',
    jsonb_build_object('kind','skill','character_id',p_character_id,'character_name',v_character.name,
      'skill_id',p_skill_id,'skill_name',v_skill->>'name','difficulty',v_difficulty,
      'attribute',v_attribute,'previous_points',v_points,'new_points',v_new_points,
      'previous_level',v_previous_level,'new_level',v_new_level,'cost',v_cost,'refunded',0)
  from public.campaign_members m
  where m.campaign_id=v_character.campaign_id and m.removed_at is null
    and m.role in ('owner','gm') and m.user_id<>auth.uid();
  get diagnostics v_notification_count=row_count;

  v_result:=jsonb_build_object('character_id',p_character_id,'skill_id',p_skill_id,
    'difficulty',v_difficulty,'attribute',v_attribute,'previous_points',v_points,
    'new_points',v_new_points,'previous_level',v_previous_level,'new_level',v_new_level,
    'cost',v_cost,'refunded',0,'available',v_balance-v_cost,
    'notification_count',v_notification_count,'session_event_created',v_session_id is not null);
  update public.character_skill_adjustment_operations set result=v_result
   where actor_id=auth.uid() and idempotency_key=p_idempotency_key;
  return v_result;
end
$skill$;

revoke all on function public.adjust_character_skill(uuid,text,integer,text,text,uuid) from public,anon,authenticated;
grant execute on function public.adjust_character_skill(uuid,text,integer,text,text,uuid) to authenticated,service_role;

commit;
