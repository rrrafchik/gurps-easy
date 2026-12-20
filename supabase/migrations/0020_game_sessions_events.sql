-- GE-019.8: campaign sessions and append-only event history.
-- Historical snapshots are immutable and never depend on current character equipment.

begin;

create table public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  status text not null default 'planned' check (status in ('planned', 'active', 'ended')),
  started_at timestamptz,
  ended_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  check ((status = 'planned' and started_at is null and ended_at is null)
    or (status = 'active' and started_at is not null and ended_at is null)
    or (status = 'ended' and started_at is not null and ended_at is not null))
);

create index game_sessions_campaign_idx on public.game_sessions(campaign_id, created_at desc);

create table public.session_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  event_type text not null check (event_type ~ '^[a-z][a-z0-9_]{0,99}$'),
  event_data jsonb not null default '{}'::jsonb check (jsonb_typeof(event_data) = 'object'),
  snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz not null default now()
);

create index session_events_order_idx on public.session_events(session_id, created_at, id);
create unique index session_events_one_cancellation_idx
  on public.session_events(session_id, (event_data->>'target_event_id'))
  where event_type = 'event_cancelled';

alter table public.game_sessions enable row level security;
alter table public.session_events enable row level security;
revoke all on public.game_sessions, public.session_events from anon, authenticated;
grant all on public.game_sessions, public.session_events to service_role;

create or replace function public.create_game_session(p_campaign_id uuid, p_title text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_session public.game_sessions%rowtype;
begin
  if auth.uid() is null or not app.has_permission(p_campaign_id, 'character.manage') then
    raise exception 'Недостаточно прав для управления сессиями' using errcode = '42501';
  end if;
  insert into public.game_sessions(campaign_id, title, created_by)
  values (p_campaign_id, btrim(p_title), auth.uid()) returning * into v_session;
  return jsonb_build_object('id', v_session.id, 'campaign_id', v_session.campaign_id,
    'title', v_session.title, 'status', v_session.status, 'started_at', v_session.started_at,
    'ended_at', v_session.ended_at, 'created_by', v_session.created_by, 'created_at', v_session.created_at);
end $$;

create or replace function public.get_game_session(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_session public.game_sessions%rowtype;
begin
  select s.* into v_session from public.game_sessions s
  where s.id = p_session_id and app.is_member(s.campaign_id);
  if not found then return null; end if;
  return jsonb_build_object('id', v_session.id, 'campaign_id', v_session.campaign_id,
    'title', v_session.title, 'status', v_session.status, 'started_at', v_session.started_at,
    'ended_at', v_session.ended_at, 'created_by', v_session.created_by, 'created_at', v_session.created_at);
end $$;

create or replace function public.transition_game_session(p_session_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_session public.game_sessions%rowtype;
begin
  if auth.uid() is null or p_action not in ('start', 'end') then
    raise exception 'Некорректный переход состояния сессии' using errcode = '22023';
  end if;
  update public.game_sessions s
     set status = case when p_action = 'start' then 'active' else 'ended' end,
         started_at = case when p_action = 'start' then now() else s.started_at end,
         ended_at = case when p_action = 'end' then now() else null end
    from public.campaigns c
   where s.id = p_session_id and c.id = s.campaign_id
     and app.has_permission(c.id, 'character.manage')
     and ((p_action = 'start' and s.status = 'planned') or (p_action = 'end' and s.status = 'active'))
  returning s.* into v_session;
  if not found then return null; end if;
  return jsonb_build_object('id', v_session.id, 'campaign_id', v_session.campaign_id,
    'title', v_session.title, 'status', v_session.status, 'started_at', v_session.started_at,
    'ended_at', v_session.ended_at, 'created_by', v_session.created_by, 'created_at', v_session.created_at);
end $$;

create or replace function public.append_session_event(
  p_session_id uuid, p_character_id uuid, p_event_type text, p_event_data jsonb, p_snapshot jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_session public.game_sessions%rowtype;
  v_character public.characters%rowtype;
  v_event public.session_events%rowtype;
  v_is_manager boolean;
begin
  if auth.uid() is null or p_event_type !~ '^[a-z][a-z0-9_]{0,99}$'
    or jsonb_typeof(p_event_data) is distinct from 'object'
    or jsonb_typeof(p_snapshot) is distinct from 'object' then
    raise exception 'Некорректные данные события' using errcode = '22023';
  end if;
  select s.* into v_session from public.game_sessions s
   where s.id = p_session_id and s.status = 'active' and app.is_member(s.campaign_id);
  if not found then raise exception 'Активная сессия недоступна' using errcode = '42501'; end if;
  v_is_manager := app.has_permission(v_session.campaign_id, 'character.manage');
  if p_character_id is null then
    if not v_is_manager then raise exception 'Для события нужен свой персонаж' using errcode = '42501'; end if;
  else
    select c.* into v_character from public.characters c
     where c.id = p_character_id and c.campaign_id = v_session.campaign_id and c.archived_at is null;
    if not found or (v_character.owner_id <> auth.uid() and not v_is_manager) then
      raise exception 'Персонаж события недоступен' using errcode = '42501';
    end if;
  end if;
  insert into public.session_events(session_id, character_id, actor_id, event_type, event_data, snapshot)
  values (p_session_id, p_character_id, auth.uid(), p_event_type, p_event_data, p_snapshot)
  returning * into v_event;
  return jsonb_build_object('id', v_event.id, 'session_id', v_event.session_id,
    'character_id', v_event.character_id, 'actor_id', v_event.actor_id,
    'event_type', v_event.event_type, 'event_data', v_event.event_data,
    'snapshot', v_event.snapshot, 'created_at', v_event.created_at);
end $$;

create or replace function public.cancel_session_event(p_session_id uuid, p_target_event_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_target public.session_events%rowtype;
  v_session public.game_sessions%rowtype;
  v_event public.session_events%rowtype;
begin
  select e.* into v_target from public.session_events e
   where e.id = p_target_event_id and e.session_id = p_session_id and e.event_type <> 'event_cancelled';
  if not found then raise exception 'Событие недоступно для отмены' using errcode = '22023'; end if;
  select s.* into v_session from public.game_sessions s
   where s.id = p_session_id and s.status in ('active', 'ended') and app.is_member(s.campaign_id);
  if not found or (v_target.actor_id <> auth.uid()
      and not app.has_permission(v_session.campaign_id, 'character.manage')) then
    raise exception 'Недостаточно прав для отмены события' using errcode = '42501';
  end if;
  insert into public.session_events(session_id, character_id, actor_id, event_type, event_data)
  values (p_session_id, v_target.character_id, auth.uid(), 'event_cancelled',
          jsonb_build_object('target_event_id', v_target.id))
  returning * into v_event;
  return jsonb_build_object('id', v_event.id, 'session_id', v_event.session_id,
    'character_id', v_event.character_id, 'actor_id', v_event.actor_id,
    'event_type', v_event.event_type, 'event_data', v_event.event_data,
    'snapshot', v_event.snapshot, 'created_at', v_event.created_at);
end $$;

create or replace function public.list_session_events(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_campaign_id uuid;
  v_is_manager boolean;
  v_events jsonb;
begin
  select s.campaign_id into v_campaign_id from public.game_sessions s
   where s.id = p_session_id and app.is_member(s.campaign_id);
  if not found then return null; end if;
  v_is_manager := app.has_permission(v_campaign_id, 'character.manage');
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'session_id', e.session_id, 'character_id', e.character_id,
    'actor_id', e.actor_id, 'event_type', e.event_type,
    'event_data', case when v_is_manager or e.actor_id = auth.uid() then e.event_data
      when e.event_type = 'event_cancelled' then jsonb_build_object('target_event_id', e.event_data->'target_event_id')
      else '{}'::jsonb end,
    'snapshot', case when v_is_manager or e.actor_id = auth.uid() then e.snapshot else '{}'::jsonb end,
    'created_at', e.created_at
  ) order by e.created_at, e.id), '[]'::jsonb) into v_events
    from public.session_events e where e.session_id = p_session_id;
  return v_events;
end $$;

revoke all on function public.create_game_session(uuid, text) from public, anon;
revoke all on function public.get_game_session(uuid) from public, anon;
revoke all on function public.transition_game_session(uuid, text) from public, anon;
revoke all on function public.append_session_event(uuid, uuid, text, jsonb, jsonb) from public, anon;
revoke all on function public.cancel_session_event(uuid, uuid) from public, anon;
revoke all on function public.list_session_events(uuid) from public, anon;
grant execute on function public.create_game_session(uuid, text) to authenticated, service_role;
grant execute on function public.get_game_session(uuid) to authenticated, service_role;
grant execute on function public.transition_game_session(uuid, text) to authenticated, service_role;
grant execute on function public.append_session_event(uuid, uuid, text, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.cancel_session_event(uuid, uuid) to authenticated, service_role;
grant execute on function public.list_session_events(uuid) to authenticated, service_role;

commit;
