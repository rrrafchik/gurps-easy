-- 0023: GE-023 secure physical/digital 3d6 checks and GM-only modifiers.
begin;

create table public.roll_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete restrict,
  idempotency_key uuid not null,
  source_type text not null check (source_type in ('attribute','skill','attack')),
  source_label text not null check (char_length(btrim(source_label)) between 1 and 120),
  base_target integer not null check (base_target between 1 and 30),
  public_modifier integer not null default 0 check (public_modifier between -30 and 30),
  private_modifier integer not null default 0 check (private_modifier between -30 and 30),
  status text not null default 'pending' check (status in ('pending','submitted')),
  roll_method text check (roll_method in ('physical','digital')),
  dice jsonb check (dice is null or jsonb_typeof(dice) = 'array'),
  rolled_total integer check (rolled_total is null or rolled_total between 3 and 18),
  submitted_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  unique(session_id, created_by, idempotency_key),
  check ((status = 'pending' and roll_method is null and rolled_total is null and submitted_at is null)
      or (status = 'submitted' and roll_method is not null and rolled_total between 3 and 18 and submitted_at is not null))
);
create index roll_requests_session_idx on public.roll_requests(session_id, created_at desc);
alter table public.roll_requests enable row level security;
revoke all on public.roll_requests from anon, authenticated;
grant all on public.roll_requests to service_role;

create or replace function public.create_roll_request(
 p_session_id uuid, p_character_id uuid, p_source_type text, p_source_label text,
 p_base_target integer, p_public_modifier integer default 0,
 p_private_modifier integer default 0, p_idempotency_key uuid default gen_random_uuid()
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_session public.game_sessions%rowtype; v_id uuid;
begin
 if auth.uid() is null or p_source_type not in ('attribute','skill','attack')
   or char_length(btrim(coalesce(p_source_label,''))) not between 1 and 120
   or p_base_target not between 1 and 30
   or p_public_modifier not between -30 and 30
   or p_private_modifier not between -30 and 30
   or p_idempotency_key is null then
   raise exception 'Некорректный запрос броска' using errcode='22023';
 end if;
 select s.* into v_session from public.game_sessions s
  where s.id=p_session_id and s.status='active'
    and app.has_permission(s.campaign_id,'character.manage');
 if not found then raise exception 'Нет прав или сессия не активна' using errcode='42501'; end if;
 if not exists(select 1 from public.characters c where c.id=p_character_id
    and c.campaign_id=v_session.campaign_id and c.archived_at is null) then
   raise exception 'Персонаж не найден в кампании' using errcode='22023';
 end if;
 insert into public.roll_requests(session_id,character_id,created_by,idempotency_key,
   source_type,source_label,base_target,public_modifier,private_modifier)
 values(p_session_id,p_character_id,auth.uid(),p_idempotency_key,p_source_type,
   btrim(p_source_label),p_base_target,p_public_modifier,p_private_modifier)
 on conflict(session_id,created_by,idempotency_key) do nothing
 returning id into v_id;
 if v_id is null then
   select id into v_id from public.roll_requests
    where session_id=p_session_id and created_by=auth.uid() and idempotency_key=p_idempotency_key;
 end if;
 return jsonb_build_object('id',v_id,'status','pending');
end $$;

create or replace function public.submit_roll_request(
 p_request_id uuid, p_character_id uuid, p_method text, p_physical_total integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_request public.roll_requests%rowtype; v_campaign_id uuid; v_bytes bytea;
 v_dice integer[] := array[]::integer[]; v_byte integer; v_total integer; i integer;
begin
 if auth.uid() is null or p_method not in ('physical','digital')
   or (p_method='physical' and (p_physical_total is null or p_physical_total not between 3 and 18))
   or (p_method='digital' and p_physical_total is not null) then
   raise exception 'Некорректный результат броска' using errcode='22023';
 end if;
 select r.* into v_request from public.roll_requests r
  join public.game_sessions s on s.id=r.session_id
  join public.characters c on c.id=r.character_id
  where r.id=p_request_id and r.character_id=p_character_id
    and r.status='pending' and s.status='active'
    and c.archived_at is null
    and (c.owner_id=auth.uid() or app.has_permission(s.campaign_id,'character.manage'))
  for update of r;
 if not found then
   select r.* into v_request from public.roll_requests r
    where r.id=p_request_id and r.status='submitted' and r.submitted_by=auth.uid();
   if found then
     return jsonb_build_object('id',v_request.id,'status','submitted',
       'roll_method',v_request.roll_method,'rolled_total',v_request.rolled_total);
   end if;
   raise exception 'Запрос броска недоступен или уже обработан' using errcode='42501';
 end if;
 if p_method='physical' then
   v_total:=p_physical_total;
 else
   for i in 1..3 loop
     loop
       v_bytes:=uuid_send(gen_random_uuid());
       v_byte:=get_byte(v_bytes, i-1);
       exit when v_byte < 252;
     end loop;
     v_dice:=array_append(v_dice, (v_byte % 6)+1);
   end loop;
   v_total:=v_dice[1]+v_dice[2]+v_dice[3];
 end if;
 update public.roll_requests set status='submitted',roll_method=p_method,
   dice=case when p_method='digital' then to_jsonb(v_dice) else null end,
   rolled_total=v_total,submitted_by=auth.uid(),submitted_at=now()
 where id=v_request.id;
 return jsonb_build_object('id',v_request.id,'status','submitted',
   'roll_method',p_method,'rolled_total',v_total);
end $$;

create or replace function public.list_session_rolls(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_campaign_id uuid; v_manager boolean; v_result jsonb;
begin
 select s.campaign_id into v_campaign_id from public.game_sessions s
  where s.id=p_session_id and app.is_member(s.campaign_id);
 if not found then return null; end if;
 v_manager:=app.has_permission(v_campaign_id,'character.manage');
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',r.id,'character_id',r.character_id,'source_type',r.source_type,
   'source_label',r.source_label,'base_target',r.base_target,
   'public_modifier',r.public_modifier,
   'target',r.base_target+r.public_modifier+case when v_manager then r.private_modifier else 0 end,
   'private_modifier',case when v_manager then r.private_modifier else null end,
   'status',r.status,'roll_method',r.roll_method,'rolled_total',r.rolled_total,
   'dice',case when v_manager then r.dice else null end,
   'success',case when v_manager and r.status='submitted' then r.rolled_total <= r.base_target+r.public_modifier+r.private_modifier else null end,
   'margin',case when v_manager and r.status='submitted' then r.base_target+r.public_modifier+r.private_modifier-r.rolled_total else null end,
   'created_at',r.created_at,'submitted_at',r.submitted_at
 ) order by r.created_at desc),'[]'::jsonb) into v_result
 from public.roll_requests r
 join public.characters c on c.id=r.character_id
 where r.session_id=p_session_id and (v_manager or c.owner_id=auth.uid());
 return v_result;
end $$;

revoke all on function public.create_roll_request(uuid,uuid,text,text,integer,integer,integer,uuid) from public,anon;
revoke all on function public.submit_roll_request(uuid,uuid,text,integer) from public,anon;
revoke all on function public.list_session_rolls(uuid) from public,anon;
grant execute on function public.create_roll_request(uuid,uuid,text,text,integer,integer,integer,uuid) to authenticated;
grant execute on function public.submit_roll_request(uuid,uuid,text,integer) to authenticated;
grant execute on function public.list_session_rolls(uuid) to authenticated;
commit;
