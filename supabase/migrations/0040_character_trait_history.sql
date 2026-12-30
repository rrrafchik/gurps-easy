-- 0040: persistent audit history for all catalog-backed trait adjustments.
-- Unlike the CP ledger, this records operations that do not move CP.
begin;

create table public.character_trait_history (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null,
  catalog_trait_id uuid not null references public.campaign_trait_catalog(id),
  trait_type text not null check (trait_type in ('advantage','disadvantage')),
  trait_name text not null,
  direction smallint not null check (direction in (-1,1)),
  previous_level integer not null check (previous_level between 0 and 100),
  new_level integer not null check (new_level between 0 and 100),
  base_cost integer not null check (base_cost between 1 and 1000),
  final_cost integer not null check (final_cost >= 0),
  net_modifier_percent integer not null default 0,
  modifiers jsonb not null default '[]'::jsonb check (jsonb_typeof(modifiers)='array'),
  cp_cost integer not null default 0 check (cp_cost >= 0),
  refunded integer not null default 0 check (refunded=0),
  created_at timestamptz not null default now(),
  unique(actor_id,idempotency_key),
  foreign key(actor_id,idempotency_key)
    references public.character_trait_adjustment_operations(actor_id,idempotency_key)
    on delete cascade
);
create index character_trait_history_character_created_idx
  on public.character_trait_history(character_id,created_at desc,id desc);

-- Backfill prior GE-027.6 operations so the first visible history is not empty.
insert into public.character_trait_history(
  campaign_id,character_id,actor_id,idempotency_key,catalog_trait_id,
  trait_type,trait_name,direction,previous_level,new_level,base_cost,
  final_cost,net_modifier_percent,modifiers,cp_cost,refunded,created_at
)
select ch.campaign_id,op.character_id,op.actor_id,op.idempotency_key,op.catalog_trait_id,
  coalesce(op.result->>'trait_type',ct.trait_type),
  coalesce(op.result->>'trait_name',ct.name),
  op.direction,
  coalesce((op.result->>'previous_level')::integer,0),
  coalesce((op.result->>'new_level')::integer,0),
  coalesce((op.result->>'base_cost')::integer,ct.base_cost),
  coalesce((op.result->>'final_cost')::integer,
    ct.base_cost*coalesce((op.result->>'new_level')::integer,0)),
  coalesce((op.result->>'net_modifier_percent')::integer,0),
  coalesce(op.result->'modifiers','[]'::jsonb),
  coalesce((op.result->>'cost')::integer,0),
  coalesce((op.result->>'refunded')::integer,0),
  op.created_at
from public.character_trait_adjustment_operations op
join public.characters ch on ch.id=op.character_id
join public.campaign_trait_catalog ct on ct.id=op.catalog_trait_id
where op.result is not null
on conflict(actor_id,idempotency_key) do nothing;

alter table public.character_trait_history enable row level security;
revoke all on public.character_trait_history from public,anon,authenticated;
grant all on public.character_trait_history to service_role;

create or replace function public.record_character_trait_history()
returns trigger language plpgsql security definer set search_path = ''
as $history$
begin
  if old.result is null and new.result is not null then
    insert into public.character_trait_history(
      campaign_id,character_id,actor_id,idempotency_key,catalog_trait_id,
      trait_type,trait_name,direction,previous_level,new_level,base_cost,
      final_cost,net_modifier_percent,modifiers,cp_cost,refunded
    )
    select ch.campaign_id,new.character_id,new.actor_id,new.idempotency_key,new.catalog_trait_id,
      new.result->>'trait_type',new.result->>'trait_name',new.direction,
      (new.result->>'previous_level')::integer,(new.result->>'new_level')::integer,
      (new.result->>'base_cost')::integer,(new.result->>'final_cost')::integer,
      coalesce((new.result->>'net_modifier_percent')::integer,0),
      coalesce(new.result->'modifiers','[]'::jsonb),
      coalesce((new.result->>'cost')::integer,0),
      coalesce((new.result->>'refunded')::integer,0)
    from public.characters ch
    where ch.id=new.character_id
    on conflict(actor_id,idempotency_key) do nothing;
  end if;
  return new;
end
$history$;

drop trigger if exists record_character_trait_history on public.character_trait_adjustment_operations;
create trigger record_character_trait_history
after update of result on public.character_trait_adjustment_operations
for each row execute function public.record_character_trait_history();

create or replace function public.list_character_trait_history(
  p_character_id uuid,
  p_limit integer default 50
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $list$
declare
  v_character public.characters%rowtype;
begin
  if auth.uid() is null or p_character_id is null
    or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Некорректный запрос истории черт' using errcode='22023';
  end if;
  select * into v_character from public.characters
  where id=p_character_id and archived_at is null;
  if not found or not app.is_member(v_character.campaign_id) then
    return null;
  end if;
  if v_character.owner_id is distinct from auth.uid()
    and not app.has_permission(v_character.campaign_id,'character.manage') then
    raise exception 'Недостаточно прав для просмотра истории черт' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',entry.id,'trait_type',entry.trait_type,'trait_name',entry.trait_name,
      'direction',entry.direction,'previous_level',entry.previous_level,'new_level',entry.new_level,
      'base_cost',entry.base_cost,'final_cost',entry.final_cost,
      'net_modifier_percent',entry.net_modifier_percent,'modifiers',entry.modifiers,
      'cp_cost',entry.cp_cost,'refunded',entry.refunded,'created_at',entry.created_at
    ) order by entry.created_at desc,entry.id desc)
    from (
      select h.* from public.character_trait_history h
      where h.character_id=p_character_id
      order by h.created_at desc,h.id desc
      limit p_limit
    ) entry
  ),'[]'::jsonb);
end
$list$;

revoke all on function public.record_character_trait_history() from public,anon,authenticated;
grant execute on function public.record_character_trait_history() to service_role;
revoke all on function public.list_character_trait_history(uuid,integer) from public,anon,authenticated;
grant execute on function public.list_character_trait_history(uuid,integer) to authenticated,service_role;

commit;
