-- 0022: GE-022 campaign room session listing and single active session invariant.
-- Multiple planned sessions are allowed; at most one active session per campaign.

begin;

do $
begin
  if exists (
    select 1 from public.game_sessions
     where status = 'active'
     group by campaign_id
    having count(*) > 1
  ) then
    raise exception 'Найдено несколько активных сессий в одной кампании; требуется ручное разрешение до применения GE-022';
  end if;
end
$;

create unique index game_sessions_one_active_per_campaign_idx
  on public.game_sessions(campaign_id)
  where status = 'active';

create or replace function public.list_campaign_game_sessions(p_campaign_id uuid)
returns table (
  id uuid,
  campaign_id uuid,
  title text,
  status text,
  started_at timestamptz,
  ended_at timestamptz,
  created_by uuid,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_member(p_campaign_id) then
    return;
  end if;
  return query
    select s.id, s.campaign_id, s.title, s.status, s.started_at, s.ended_at, s.created_by, s.created_at
      from public.game_sessions s
     where s.campaign_id = p_campaign_id
     order by case s.status when 'active' then 0 when 'planned' then 1 else 2 end,
              s.created_at desc;
end
$$;

revoke all on function public.list_campaign_game_sessions(uuid) from public, anon;
grant execute on function public.list_campaign_game_sessions(uuid) to authenticated;

commit;
