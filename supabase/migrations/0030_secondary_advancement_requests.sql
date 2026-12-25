-- 0030: structured, GM-approved secondary-characteristic advancement.
-- Requests are informational until GM approval; CP is spent only in the approval transaction.
begin;

alter table public.character_advancement_requests
  add column stat_key text,
  add column previous_adjustment numeric,
  add column requested_adjustment numeric,
  add column previous_value numeric,
  add column requested_value numeric;

alter table public.campaign_advancement_settings
  alter column policies set default
  '{"attributes":"self","secondary":"approval","skills":"approval","advantages":"approval","disadvantages":"approval","abilities":"approval"}'::jsonb;
update public.campaign_advancement_settings
   set policies=jsonb_set(policies,'{secondary}','"approval"'::jsonb,true),
       updated_at=now()
 where policies->>'secondary'='self';

alter table public.character_advancement_requests
  add constraint character_advancement_secondary_key_check
    check (stat_key is null or stat_key in ('hp','fp','will','per','basicSpeed','basicMove')),
  add constraint character_advancement_secondary_snapshot_check
    check (
      (stat_key is null and previous_adjustment is null and requested_adjustment is null
        and previous_value is null and requested_value is null)
      or
      (category='secondary' and stat_key is not null
        and previous_adjustment is not null and requested_adjustment is not null
        and previous_value is not null and requested_value is not null
        and requested_adjustment > previous_adjustment
        and requested_value > previous_value
        and (stat_key <> 'basicSpeed' or
          (mod(previous_adjustment * 4,1)=0 and mod(requested_adjustment * 4,1)=0))
        and (stat_key = 'basicSpeed' or
          (previous_adjustment=trunc(previous_adjustment)
            and requested_adjustment=trunc(requested_adjustment)))
      )
    );

create unique index character_advancement_one_pending_secondary_idx
  on public.character_advancement_requests(character_id,stat_key)
  where status='pending' and stat_key is not null;

-- Prevent an owner from bypassing the approval/ledger flow by PATCHing JSON directly.
-- GM manual corrections remain allowed and are intentionally not charged to CP.
create or replace function public.guard_owner_secondary_adjustments()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if auth.uid() is not null
    and auth.uid()=old.owner_id
    and not app.has_permission(old.campaign_id,'character.manage')
    and ROW(
      coalesce((old.data#>>'{secondary_adjustments,hp}')::numeric,0),
      coalesce((old.data#>>'{secondary_adjustments,fp}')::numeric,0),
      coalesce((old.data#>>'{secondary_adjustments,will}')::numeric,0),
      coalesce((old.data#>>'{secondary_adjustments,per}')::numeric,0),
      coalesce((old.data#>>'{secondary_adjustments,basicSpeed}')::numeric,0),
      coalesce((old.data#>>'{secondary_adjustments,basicMove}')::numeric,0),
      coalesce((old.data#>>'{secondary_manual_adjustments,hp}')::numeric,0),
      coalesce((old.data#>>'{secondary_manual_adjustments,fp}')::numeric,0),
      coalesce((old.data#>>'{secondary_manual_adjustments,will}')::numeric,0),
      coalesce((old.data#>>'{secondary_manual_adjustments,per}')::numeric,0),
      coalesce((old.data#>>'{secondary_manual_adjustments,basicSpeed}')::numeric,0),
      coalesce((old.data#>>'{secondary_manual_adjustments,basicMove}')::numeric,0)
    ) is distinct from ROW(
      coalesce((new.data#>>'{secondary_adjustments,hp}')::numeric,0),
      coalesce((new.data#>>'{secondary_adjustments,fp}')::numeric,0),
      coalesce((new.data#>>'{secondary_adjustments,will}')::numeric,0),
      coalesce((new.data#>>'{secondary_adjustments,per}')::numeric,0),
      coalesce((new.data#>>'{secondary_adjustments,basicSpeed}')::numeric,0),
      coalesce((new.data#>>'{secondary_adjustments,basicMove}')::numeric,0),
      coalesce((new.data#>>'{secondary_manual_adjustments,hp}')::numeric,0),
      coalesce((new.data#>>'{secondary_manual_adjustments,fp}')::numeric,0),
      coalesce((new.data#>>'{secondary_manual_adjustments,will}')::numeric,0),
      coalesce((new.data#>>'{secondary_manual_adjustments,per}')::numeric,0),
      coalesce((new.data#>>'{secondary_manual_adjustments,basicSpeed}')::numeric,0),
      coalesce((new.data#>>'{secondary_manual_adjustments,basicMove}')::numeric,0)
    ) then
    raise exception 'Повышение вторичных характеристик доступно только через заявку мастеру'
      using errcode='42501';
  end if;
  return new;
end
$$;

drop trigger if exists characters_guard_secondary_adjustments on public.characters;
create trigger characters_guard_secondary_adjustments
before update of data on public.characters
for each row execute function public.guard_owner_secondary_adjustments();

create or replace function public.request_secondary_character_advancement(
  p_character_id uuid,
  p_stat_key text
) returns jsonb
language plpgsql
security definer
set search_path=''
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
    when 'basicMove' then floor(((v_character.data#>>'{attributes,ht}')::numeric
      + (v_character.data#>>'{attributes,dx}')::numeric)/4) + v_adjustment + v_manual_adjustment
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

create or replace function public.list_campaign_secondary_advancement_requests(p_campaign_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  if auth.uid() is null or not app.has_permission(p_campaign_id,'character.manage') then
    raise exception 'Недостаточно прав' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',r.id,'character_id',r.character_id,'character_name',c.name,
      'requester_id',r.requester_id,'stat_key',r.stat_key,'description',r.description,
      'previous_value',r.previous_value,'requested_value',r.requested_value,
      'cost',r.cost,'status',r.status,'created_at',r.created_at,
      'available',(select coalesce(sum(l.delta),0) from public.character_point_ledger l where l.character_id=r.character_id)
    ) order by r.created_at)
    from public.character_advancement_requests r
    join public.characters c on c.id=r.character_id
    where r.campaign_id=p_campaign_id and r.category='secondary'
      and r.stat_key is not null and r.status='pending' and c.archived_at is null
  ),'[]'::jsonb);
end
$$;

create or replace function public.list_character_secondary_advancement_requests(p_character_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare v_character public.characters%rowtype;
begin
  select * into v_character from public.characters
   where id=p_character_id and archived_at is null;
  if not found or not app.is_member(v_character.campaign_id) then return null; end if;
  if v_character.owner_id<>auth.uid()
    and not app.has_permission(v_character.campaign_id,'character.manage') then
    raise exception 'Недостаточно прав' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',r.id,'stat_key',r.stat_key,'description',r.description,
      'previous_value',r.previous_value,'requested_value',r.requested_value,
      'cost',r.cost,'status',r.status,'created_at',r.created_at,
      'reviewed_at',r.reviewed_at
    ) order by r.created_at desc)
    from public.character_advancement_requests r
    where r.character_id=p_character_id and r.category='secondary'
      and r.stat_key is not null
  ),'[]'::jsonb);
end
$$;

create or replace function public.review_secondary_character_advancement(
  p_request_id uuid,
  p_approve boolean
) returns jsonb
language plpgsql
security definer
set search_path=''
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
      when 'basicMove' then floor(((v_character.data#>>'{attributes,ht}')::numeric
        + (v_character.data#>>'{attributes,dx}')::numeric)/4) + v_current_adjustment + v_current_manual_adjustment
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

create or replace function public.get_campaign_advancement_policy(p_campaign_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  if auth.uid() is null or not app.is_member(p_campaign_id) then return null; end if;
  if not app.has_permission(p_campaign_id,'character.manage') then
    raise exception 'Недостаточно прав' using errcode='42501';
  end if;
  return coalesce((select policies from public.campaign_advancement_settings where campaign_id=p_campaign_id),
    '{"attributes":"self","secondary":"approval","skills":"approval","advantages":"approval","disadvantages":"approval","abilities":"approval"}'::jsonb);
end
$$;

create or replace function public.set_campaign_advancement_policy(p_campaign_id uuid,p_policies jsonb)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare v_key text; v_value text;
begin
  if auth.uid() is null or not app.has_permission(p_campaign_id,'character.manage') then
    raise exception 'Недостаточно прав' using errcode='42501';
  end if;
  if jsonb_typeof(p_policies) is distinct from 'object' then
    raise exception 'Некорректные настройки' using errcode='22023';
  end if;
  for v_key,v_value in select key,value#>>'{}' from jsonb_each(p_policies) loop
    if v_key not in ('attributes','secondary','skills','advantages','disadvantages','abilities')
      or v_value is null
      or v_value not in ('self','approval','disabled')
      or (v_key='secondary' and v_value='self') then
      raise exception 'Для вторичных характеристик разрешены только approval или disabled; остальные политики должны быть self, approval или disabled'
        using errcode='22023';
    end if;
  end loop;
  insert into public.campaign_advancement_settings(campaign_id,policies,updated_by,updated_at)
  values(p_campaign_id,p_policies,auth.uid(),now())
  on conflict(campaign_id) do update
    set policies=excluded.policies,updated_by=excluded.updated_by,updated_at=now();
  return p_policies;
end
$$;

-- The previous direct HP/FP purchase path is intentionally closed. All six
-- secondary characteristics now use the same GM approval workflow.
revoke all on function public.guard_owner_secondary_adjustments() from public,anon,authenticated;
revoke all on function public.purchase_secondary_adjustment(uuid,text,integer) from public,anon,authenticated;
revoke all on function public.request_secondary_character_advancement(uuid,text) from public,anon;
revoke all on function public.list_campaign_secondary_advancement_requests(uuid) from public,anon;
revoke all on function public.list_character_secondary_advancement_requests(uuid) from public,anon;
revoke all on function public.review_secondary_character_advancement(uuid,boolean) from public,anon;

grant execute on function public.request_secondary_character_advancement(uuid,text) to authenticated,service_role;
grant execute on function public.list_campaign_secondary_advancement_requests(uuid) to authenticated,service_role;
grant execute on function public.list_character_secondary_advancement_requests(uuid) to authenticated,service_role;
grant execute on function public.review_secondary_character_advancement(uuid,boolean) to authenticated,service_role;

commit;
