-- 0028: character point ledger and campaign advancement policy.
begin;

create table public.campaign_advancement_settings (
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 policies jsonb not null default '{"attributes":"self","secondary":"self","skills":"approval","advantages":"approval","disadvantages":"approval","abilities":"approval"}'::jsonb,
 updated_by uuid references auth.users(id),
 updated_at timestamptz not null default now(),
 constraint campaign_advancement_policies_object check (jsonb_typeof(policies)='object')
);
alter table public.campaign_advancement_settings enable row level security;
revoke all on public.campaign_advancement_settings from anon, authenticated;
grant all on public.campaign_advancement_settings to service_role;

create table public.character_point_ledger (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 character_id uuid not null references public.characters(id) on delete cascade,
 actor_id uuid not null references auth.users(id),
 entry_type text not null check (entry_type in ('award','spend','adjustment')),
 category text not null check (category in ('session','attributes','secondary','skills','advantages','disadvantages','abilities','correction')),
 delta integer not null check (delta <> 0),
 description text not null check (length(trim(description)) between 1 and 500),
 created_at timestamptz not null default now()
);
create index character_point_ledger_character_idx on public.character_point_ledger(character_id,created_at,id);
alter table public.character_point_ledger enable row level security;
revoke all on public.character_point_ledger from anon, authenticated;
grant all on public.character_point_ledger to service_role;

create table public.character_advancement_requests (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 character_id uuid not null references public.characters(id) on delete cascade,
 requester_id uuid not null references auth.users(id),
 category text not null check (category in ('attributes','secondary','skills','advantages','disadvantages','abilities')),
 cost integer not null check (cost > 0),
 description text not null check (length(trim(description)) between 1 and 500),
 status text not null default 'pending' check (status in ('pending','approved','rejected')),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 created_at timestamptz not null default now()
);
create index character_advancement_requests_campaign_idx on public.character_advancement_requests(campaign_id,status,created_at);
alter table public.character_advancement_requests enable row level security;
revoke all on public.character_advancement_requests from anon, authenticated;
grant all on public.character_advancement_requests to service_role;

create or replace function public.get_character_point_account(p_character_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_character public.characters%rowtype; v_balance integer; v_earned integer; v_spent integer;
begin
 select * into v_character from public.characters where id=p_character_id and archived_at is null;
 if not found or not app.is_member(v_character.campaign_id) then return null; end if;
 if v_character.owner_id<>auth.uid() and not app.has_permission(v_character.campaign_id,'character.manage') then
  raise exception 'Недостаточно прав' using errcode='42501';
 end if;
 select coalesce(sum(delta),0),coalesce(sum(delta) filter(where delta>0),0),
        coalesce(-sum(delta) filter(where delta<0),0)
 into v_balance,v_earned,v_spent from public.character_point_ledger where character_id=p_character_id;
 return jsonb_build_object('earned',v_earned,'spent',v_spent,'available',v_balance,
  'pending_requests',(select count(*) from public.character_advancement_requests where character_id=p_character_id and status='pending'));
end $$;

create or replace function public.list_character_advancement_requests(p_campaign_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $func$
begin
 if auth.uid() is null or not app.has_permission(p_campaign_id,'character.manage') then
  raise exception 'Недостаточно прав' using errcode='42501';
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',r.id,'character_id',r.character_id,'requester_id',r.requester_id,
  'category',r.category,'cost',r.cost,'description',r.description,
  'status',r.status,'created_at',r.created_at
 ) order by r.created_at) from public.character_advancement_requests r
 where r.campaign_id=p_campaign_id and r.status='pending'),'[]'::jsonb);
end $func$;

create or replace function public.award_character_points(
 p_character_id uuid,p_amount integer,p_description text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_character public.characters%rowtype; v_entry public.character_point_ledger%rowtype;
begin
 if auth.uid() is null or p_amount not between 1 and 1000 or length(trim(coalesce(p_description,''))) not between 1 and 500 then
  raise exception 'Некорректное начисление очков' using errcode='22023';
 end if;
 select * into v_character from public.characters where id=p_character_id and archived_at is null for update;
 if not found or not app.has_permission(v_character.campaign_id,'character.manage') then
  raise exception 'Недостаточно прав' using errcode='42501';
 end if;
 insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
 values(v_character.campaign_id,p_character_id,auth.uid(),'award','session',p_amount,trim(p_description))
 returning * into v_entry;
 return jsonb_build_object('id',v_entry.id,'delta',v_entry.delta,'created_at',v_entry.created_at);
end $$;

create or replace function public.request_character_advancement(
 p_character_id uuid,p_category text,p_cost integer,p_description text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_character public.characters%rowtype; v_policy text; v_balance integer; v_request public.character_advancement_requests%rowtype;
begin
 if auth.uid() is null or p_category not in ('attributes','secondary','skills','advantages','disadvantages','abilities')
  or p_cost not between 1 and 10000 or length(trim(coalesce(p_description,''))) not between 1 and 500 then
  raise exception 'Некорректная заявка на развитие' using errcode='22023';
 end if;
 select * into v_character from public.characters where id=p_character_id and archived_at is null for update;
 if not found or v_character.owner_id<>auth.uid() then raise exception 'Только владелец персонажа может подать заявку' using errcode='42501'; end if;
 select coalesce(sum(delta),0) into v_balance from public.character_point_ledger where character_id=p_character_id;
 if v_balance<p_cost then raise exception 'Недостаточно свободных очков персонажа' using errcode='22023'; end if;
 select coalesce(policies->>p_category,'approval') into v_policy from public.campaign_advancement_settings where campaign_id=v_character.campaign_id;
 if v_policy is null then v_policy:='approval'; end if;
 if v_policy not in ('self','approval','disabled') then v_policy:='approval'; end if;
 if v_policy='disabled' then raise exception 'Эта категория улучшений запрещена настройками кампании' using errcode='42501'; end if;
 insert into public.character_advancement_requests(campaign_id,character_id,requester_id,category,cost,description,status,reviewed_by,reviewed_at)
 values(v_character.campaign_id,p_character_id,auth.uid(),p_category,p_cost,trim(p_description),
  case when v_policy='self' then 'approved' else 'pending' end,
  case when v_policy='self' then auth.uid() else null end,
  case when v_policy='self' then now() else null end)
 returning * into v_request;
 if v_policy='self' then
  insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
  values(v_character.campaign_id,p_character_id,auth.uid(),'spend',p_category,-p_cost,trim(p_description));
 end if;
 return jsonb_build_object('id',v_request.id,'status',v_request.status,'cost',v_request.cost);
end $$;

create or replace function public.review_character_advancement(
 p_request_id uuid,p_approve boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_request public.character_advancement_requests%rowtype; v_balance integer;
begin
 select * into v_request from public.character_advancement_requests where id=p_request_id for update;
 if not found or not app.has_permission(v_request.campaign_id,'character.manage') then
  raise exception 'Недостаточно прав или заявка не найдена' using errcode='42501';
 end if;
 if v_request.status<>'pending' then raise exception 'Заявка уже рассмотрена' using errcode='22023'; end if;
 if p_approve then
  select coalesce(sum(delta),0) into v_balance from public.character_point_ledger where character_id=v_request.character_id;
  if v_balance<v_request.cost then raise exception 'Недостаточно свободных очков персонажа' using errcode='22023'; end if;
  insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
  values(v_request.campaign_id,v_request.character_id,auth.uid(),'spend',v_request.category,-v_request.cost,v_request.description);
 end if;
 update public.character_advancement_requests set status=case when p_approve then 'approved' else 'rejected' end,
  reviewed_by=auth.uid(),reviewed_at=now() where id=p_request_id returning * into v_request;
 return jsonb_build_object('id',v_request.id,'status',v_request.status,'reviewed_at',v_request.reviewed_at);
end $$;

create or replace function public.purchase_secondary_adjustment(
 p_character_id uuid,p_key text,p_levels integer
) returns jsonb language plpgsql security definer set search_path='' as $func$
declare v_character public.characters%rowtype; v_cost integer; v_current integer; v_next integer; v_balance integer; v_state public.character_states%rowtype; v_policy text;
begin
 if auth.uid() is null or p_key not in ('hp','fp') or p_levels not between 1 and 20 then
  raise exception 'Некорректное улучшение вторичной характеристики' using errcode='22023';
 end if;
 select * into v_character from public.characters where id=p_character_id and archived_at is null for update;
 if not found or v_character.owner_id<>auth.uid() then raise exception 'Только владелец персонажа может покупать улучшения' using errcode='42501'; end if;
 select coalesce((select policies->>'secondary' from public.campaign_advancement_settings where campaign_id=v_character.campaign_id),'self') into v_policy;
 if v_policy<>'self' then raise exception 'Покупка вторичных характеристик требует одобрения GM или запрещена настройками кампании' using errcode='42501'; end if;
 v_cost:=p_levels*case when p_key='hp' then 2 else 3 end;
 select coalesce(sum(delta),0) into v_balance from public.character_point_ledger where character_id=p_character_id;
 if v_balance<v_cost then raise exception 'Недостаточно свободных очков персонажа' using errcode='22023'; end if;
 v_current:=coalesce((v_character.data#>>array['secondary_adjustments',p_key])::integer,0);
 v_next:=v_current+p_levels;
 update public.characters set data=jsonb_set(
  case when jsonb_typeof(data->'secondary_adjustments')='object' then data else jsonb_set(data,'{secondary_adjustments}','{}'::jsonb,true) end,
  array['secondary_adjustments',p_key],to_jsonb(v_next),true),version=version+1,updated_at=now()
 where id=p_character_id;
 update public.character_states set
  current_hp=case when p_key='hp' then least(current_hp,(v_character.data#>>'{attributes,st}')::integer+v_next) else current_hp end,
  current_fp=case when p_key='fp' then least(current_fp,(v_character.data#>>'{attributes,ht}')::integer+v_next) else current_fp end,
  version=version+1,updated_at=now()
 where character_id=p_character_id;
 insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
 values(v_character.campaign_id,p_character_id,auth.uid(),'spend','secondary',-v_cost,
  case when p_key='hp' then 'Повышение максимума HP на ' else 'Повышение максимума FP на ' end||p_levels);
 return jsonb_build_object('key',p_key,'levels',v_next,'cost',v_cost,'available',v_balance-v_cost);
end $func$;

create or replace function public.get_campaign_advancement_policy(p_campaign_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $func$
begin
 if auth.uid() is null or not app.is_member(p_campaign_id) then return null; end if;
 if not app.has_permission(p_campaign_id,'character.manage') then
  raise exception 'Недостаточно прав' using errcode='42501';
 end if;
 return coalesce((select policies from public.campaign_advancement_settings where campaign_id=p_campaign_id),
  '{"attributes":"self","secondary":"self","skills":"approval","advantages":"approval","disadvantages":"approval","abilities":"approval"}'::jsonb);
end $func$;

create or replace function public.set_campaign_advancement_policy(p_campaign_id uuid,p_policies jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_key text; v_value text;
begin
 if auth.uid() is null or not app.has_permission(p_campaign_id,'character.manage') then raise exception 'Недостаточно прав' using errcode='42501'; end if;
 if jsonb_typeof(p_policies) is distinct from 'object' then raise exception 'Некорректные настройки' using errcode='22023'; end if;
 for v_key,v_value in select key,value#>>'{}' from jsonb_each(p_policies) loop
  if v_key not in ('attributes','secondary','skills','advantages','disadvantages','abilities')
   or v_value not in ('self','approval','disabled') then raise exception 'Недопустимая политика развития' using errcode='22023'; end if;
 end loop;
 insert into public.campaign_advancement_settings(campaign_id,policies,updated_by,updated_at)
 values(p_campaign_id,p_policies,auth.uid(),now())
 on conflict(campaign_id) do update set policies=excluded.policies,updated_by=excluded.updated_by,updated_at=now();
 return p_policies;
end $$;

revoke all on function public.get_character_point_account(uuid) from public,anon;
revoke all on function public.list_character_advancement_requests(uuid) from public,anon;
revoke all on function public.award_character_points(uuid,integer,text) from public,anon;
revoke all on function public.request_character_advancement(uuid,text,integer,text) from public,anon;
revoke all on function public.review_character_advancement(uuid,boolean) from public,anon;
revoke all on function public.purchase_secondary_adjustment(uuid,text,integer) from public,anon;
revoke all on function public.get_campaign_advancement_policy(uuid) from public,anon;
revoke all on function public.set_campaign_advancement_policy(uuid,jsonb) from public,anon;
grant execute on function public.get_character_point_account(uuid) to authenticated,service_role;
grant execute on function public.award_character_points(uuid,integer,text) to authenticated,service_role;
grant execute on function public.purchase_secondary_adjustment(uuid,text,integer) to authenticated,service_role;
grant execute on function public.get_campaign_advancement_policy(uuid) to authenticated,service_role;
grant execute on function public.set_campaign_advancement_policy(uuid,jsonb) to authenticated,service_role;

commit;
