-- 0052: idempotent GM character point awards.
begin;

create table public.character_point_award_operations (
  actor_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  character_id uuid not null references public.characters(id) on delete cascade,
  amount integer not null check (amount between 1 and 1000),
  description text not null check (length(trim(description)) between 1 and 500),
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key)
);
alter table public.character_point_award_operations enable row level security;
revoke all on public.character_point_award_operations from public, anon, authenticated;
grant all on public.character_point_award_operations to service_role;

drop function if exists public.award_character_points(uuid, integer, text);

create or replace function public.award_character_points(
  p_character_id uuid,
  p_amount integer,
  p_description text,
  p_idempotency_key uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $award$
declare
  v_character public.characters%rowtype;
  v_operation public.character_point_award_operations%rowtype;
  v_entry public.character_point_ledger%rowtype;
  v_description text;
  v_result jsonb;
begin
  v_description := btrim(coalesce(p_description, ''));
  if auth.uid() is null
    or p_character_id is null
    or p_amount not between 1 and 1000
    or length(v_description) not between 1 and 500
    or p_idempotency_key is null then
    raise exception 'Некорректное начисление очков' using errcode = '22023';
  end if;

  insert into public.character_point_award_operations(
    actor_id, idempotency_key, character_id, amount, description
  ) values (
    auth.uid(), p_idempotency_key, p_character_id, p_amount, v_description
  ) on conflict (actor_id, idempotency_key) do nothing;

  select * into v_operation
  from public.character_point_award_operations
  where actor_id = auth.uid() and idempotency_key = p_idempotency_key
  for update;

  if not found
    or v_operation.character_id <> p_character_id
    or v_operation.amount <> p_amount
    or v_operation.description <> v_description then
    raise exception 'Ключ повтора уже использован для другого начисления' using errcode = '22023';
  end if;

  if v_operation.result is not null then
    return v_operation.result;
  end if;

  select * into v_character
  from public.characters
  where id = p_character_id and archived_at is null
  for update;

  if not found or not app.has_permission(v_character.campaign_id, 'character.manage') then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;

  insert into public.character_point_ledger(
    campaign_id, character_id, actor_id, entry_type, category, delta, description
  ) values (
    v_character.campaign_id, p_character_id, auth.uid(),
    'award', 'session', p_amount, v_description
  ) returning * into v_entry;

  v_result := jsonb_build_object(
    'id', v_entry.id,
    'delta', v_entry.delta,
    'created_at', v_entry.created_at
  );

  update public.character_point_award_operations
  set result = v_result
  where actor_id = auth.uid() and idempotency_key = p_idempotency_key;

  return v_result;
end
$award$;

revoke all on function public.award_character_points(uuid, integer, text, uuid) from public, anon;
grant execute on function public.award_character_points(uuid, integer, text, uuid) to authenticated, service_role;

commit;
