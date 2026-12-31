-- 0053: atomic, actor-scoped idempotent character creation.
begin;

create table public.character_creation_operations (
  actor_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  name text not null,
  concept text not null,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  -- Keep the original UUID as a tombstone: deleting a character must not
  -- make an old idempotency key eligible to create a replacement.
  character_id uuid,
  created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key),
  check (owner_id = actor_id)
);

alter table public.character_creation_operations enable row level security;
revoke all on public.character_creation_operations from public, anon, authenticated;
grant all on public.character_creation_operations to service_role;

create or replace function public.create_character_idempotent(
  p_campaign_id uuid,
  p_owner_id uuid,
  p_name text,
  p_concept text,
  p_data jsonb,
  p_idempotency_key uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $create$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_concept text := btrim(coalesce(p_concept, ''));
  v_operation public.character_creation_operations%rowtype;
  v_character public.characters%rowtype;
begin
  if v_actor is null then
    raise exception 'Требуется вход.' using errcode = '28000';
  end if;
  if p_idempotency_key is null or p_campaign_id is null or p_owner_id is distinct from v_actor
     or length(v_name) not between 1 and 120 or length(v_concept) > 500
     or p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Некорректные данные создания персонажа.' using errcode = '22023';
  end if;
  if not app.has_campaign_permission(p_campaign_id, v_actor, 'character.create')
     or not exists (select 1 from public.campaigns c where c.id = p_campaign_id and c.archived_at is null) then
    raise exception 'Недостаточно прав или кампания недоступна.' using errcode = '42501';
  end if;

  insert into public.character_creation_operations(
    actor_id, idempotency_key, campaign_id, owner_id, name, concept, data
  ) values (v_actor, p_idempotency_key, p_campaign_id, p_owner_id, v_name, v_concept, p_data)
  on conflict (actor_id, idempotency_key) do nothing;

  select * into v_operation
    from public.character_creation_operations
   where actor_id = v_actor and idempotency_key = p_idempotency_key
   for update;

  if not found or v_operation.campaign_id <> p_campaign_id
     or v_operation.owner_id <> p_owner_id
     or v_operation.name <> v_name
     or v_operation.concept <> v_concept
     or v_operation.data <> p_data then
    raise exception 'Ключ создания уже использован с другими данными.' using errcode = '22023';
  end if;

  if v_operation.character_id is not null then
    return jsonb_build_object('character_id', v_operation.character_id, 'replayed', true);
  end if;

  insert into public.characters(campaign_id, owner_id, name, concept, data)
  values (p_campaign_id, v_actor, v_name, v_concept, p_data)
  returning * into v_character;

  update public.character_creation_operations
     set character_id = v_character.id
   where actor_id = v_actor and idempotency_key = p_idempotency_key;

  return jsonb_build_object('character_id', v_character.id, 'replayed', false);
end
$create$;

create or replace function public.get_character_creation_result(p_idempotency_key uuid)
returns uuid
language sql
security definer
stable
set search_path = ''
as $lookup$
  select op.character_id
    from public.character_creation_operations op
   where op.actor_id = auth.uid()
     and op.idempotency_key = p_idempotency_key
     and auth.uid() is not null;
$lookup$;

revoke all on function public.create_character_idempotent(uuid,uuid,text,text,jsonb,uuid) from public, anon;
revoke all on function public.get_character_creation_result(uuid) from public, anon;
grant execute on function public.create_character_idempotent(uuid,uuid,text,text,jsonb,uuid) to authenticated, service_role;
grant execute on function public.get_character_creation_result(uuid) to authenticated, service_role;

commit;
