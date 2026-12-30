-- 0041: GM-defined prerequisites and incompatibilities for campaign trait catalog entries.
-- These are campaign-specific constraints, not universal automatic GURPS rules.
begin;

alter table public.campaign_trait_catalog
  add column prerequisites jsonb not null default '[]'::jsonb
    check (jsonb_typeof(prerequisites) = 'array'),
  add column incompatible_trait_ids uuid[] not null default '{}'::uuid[];

create or replace function public.save_campaign_trait_catalog_entry_v3(
  p_campaign_id uuid,
  p_trait_id uuid,
  p_trait_type text,
  p_name text,
  p_description text,
  p_cost_mode text,
  p_base_cost integer,
  p_max_level integer,
  p_source text,
  p_allowed_modifiers jsonb,
  p_prerequisites jsonb,
  p_incompatible_trait_ids uuid[]
) returns public.campaign_trait_catalog
language plpgsql security definer set search_path = ''
as $save$
declare
  v_trait public.campaign_trait_catalog%rowtype;
  v_item jsonb;
  v_seen uuid[] := '{}'::uuid[];
  v_required_id uuid;
  v_min_level integer;
  v_required_max_level integer;
  v_incompatible uuid[] := coalesce(p_incompatible_trait_ids,'{}'::uuid[]);
  v_used boolean;
begin
  if auth.uid() is null or p_campaign_id is null
    or not app.has_permission(p_campaign_id,'character.manage') then
    raise exception 'Управлять каталогом черт может только мастер' using errcode='42501';
  end if;
  -- Serialize catalog constraint edits within a campaign to prevent concurrent cycles.
  perform 1 from public.campaigns c where c.id=p_campaign_id for update;
  if p_prerequisites is null or jsonb_typeof(p_prerequisites)<>'array'
    or jsonb_array_length(p_prerequisites)>30
    or cardinality(v_incompatible)>30 then
    raise exception 'Слишком много или некорректно задано требований и несовместимостей' using errcode='22023';
  end if;
  if cardinality(v_incompatible)<>(select count(distinct x.id) from unnest(v_incompatible) as x(id)) then
    raise exception 'Несовместимая черта указана повторно' using errcode='22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_prerequisites)
  loop
    if coalesce(v_item->>'trait_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or coalesce(v_item->>'min_level','') !~ '^[1-9][0-9]*$' then
      raise exception 'Некорректное требование к другой черте' using errcode='22023';
    end if;
    v_required_id:=(v_item->>'trait_id')::uuid;
    v_min_level:=(v_item->>'min_level')::integer;
    select c.max_level into v_required_max_level
    from public.campaign_trait_catalog c
    where c.id=v_required_id and c.campaign_id=p_campaign_id;
    if v_required_id=p_trait_id or v_required_id=any(v_seen)
      or v_required_max_level is null or v_min_level>v_required_max_level then
      raise exception 'Требование должно ссылаться на другую уникальную черту этой кампании и допустимый уровень' using errcode='22023';
    end if;
    v_seen:=array_append(v_seen,v_required_id);
  end loop;

  if p_trait_id is not null and exists (
    with recursive dependency_path(trait_id) as (
      select (value->>'trait_id')::uuid
      from jsonb_array_elements(p_prerequisites)
      union
      select (requirement.value->>'trait_id')::uuid
      from dependency_path path
      join public.campaign_trait_catalog required_trait on required_trait.id=path.trait_id
      cross join jsonb_array_elements(required_trait.prerequisites) requirement(value)
    )
    select 1 from dependency_path where trait_id=p_trait_id
  ) then
    raise exception 'Циклическая зависимость между чертами запрещена' using errcode='22023';
  end if;

  if exists(select 1 from unnest(v_incompatible) as x(id) where x.id=any(v_seen)) then
    raise exception 'Одна черта не может одновременно быть требованием и несовместимостью' using errcode='22023';
  end if;
  if p_trait_id is not null and p_trait_id=any(v_incompatible) then
    raise exception 'Черта не может быть несовместима сама с собой' using errcode='22023';
  end if;
  if exists (
    select 1 from unnest(v_incompatible) as x(id)
    where not exists(select 1 from public.campaign_trait_catalog c
      where c.id=x.id and c.campaign_id=p_campaign_id)
  ) then
    raise exception 'Несовместимость должна ссылаться на черту этой кампании' using errcode='22023';
  end if;

  if p_trait_id is not null and exists (
    select 1
    from public.campaign_trait_catalog dependent
    cross join jsonb_array_elements(dependent.prerequisites) requirement(value)
    where dependent.campaign_id=p_campaign_id
      and dependent.id<>p_trait_id
      and requirement.value->>'trait_id'=p_trait_id::text
      and (requirement.value->>'min_level')::integer>p_max_level
  ) then
    raise exception 'Новый максимальный уровень ниже требования другой черты' using errcode='22023';
  end if;

  v_trait:=public.save_campaign_trait_catalog_entry_v2(
    p_campaign_id,p_trait_id,p_trait_type,p_name,p_description,
    p_cost_mode,p_base_cost,p_max_level,p_source,p_allowed_modifiers
  );

  select exists (
    select 1 from public.character_trait_adjustment_operations op
    where op.catalog_trait_id=v_trait.id and op.result is not null
  ) into v_used;

  if v_used and (v_trait.prerequisites is distinct from p_prerequisites
    or v_trait.incompatible_trait_ids is distinct from v_incompatible) then
    raise exception 'Нельзя менять требования и несовместимости после приобретения черты персонажем' using errcode='22023';
  end if;

  update public.campaign_trait_catalog
  set prerequisites=p_prerequisites,incompatible_trait_ids=v_incompatible,updated_at=now()
  where id=v_trait.id
  returning * into v_trait;
  return v_trait;
end
$save$;

create or replace function public.guard_character_trait_requirements()
returns trigger language plpgsql security definer set search_path = ''
as $guard$
declare
  v_entry jsonb;
  v_catalog public.campaign_trait_catalog%rowtype;
  v_requirement jsonb;
  v_required_id text;
  v_min_level integer;
  v_incompatible_id uuid;
begin
  if tg_op='UPDATE'
    and coalesce(old.data->'advantages','[]'::jsonb)=coalesce(new.data->'advantages','[]'::jsonb)
    and coalesce(old.data->'disadvantages','[]'::jsonb)=coalesce(new.data->'disadvantages','[]'::jsonb) then
    return new;
  end if;

  for v_entry in
    select value from jsonb_array_elements(
      coalesce(new.data->'advantages','[]'::jsonb) ||
      coalesce(new.data->'disadvantages','[]'::jsonb)
    )
  loop
    if coalesce((v_entry->>'level')::integer,0)<=0 or v_entry->>'catalog_id' is null then
      continue;
    end if;

    select * into v_catalog from public.campaign_trait_catalog c
    where c.id::text=v_entry->>'catalog_id' and c.campaign_id=new.campaign_id;
    if not found then
      raise exception 'Черта каталога больше не существует в этой кампании' using errcode='22023';
    end if;

    for v_requirement in select value from jsonb_array_elements(v_catalog.prerequisites)
    loop
      v_required_id:=v_requirement->>'trait_id';
      v_min_level:=(v_requirement->>'min_level')::integer;
      if not exists (
        select 1 from jsonb_array_elements(
          coalesce(new.data->'advantages','[]'::jsonb) ||
          coalesce(new.data->'disadvantages','[]'::jsonb)
        ) active(value)
        where active.value->>'catalog_id'=v_required_id
          and coalesce((active.value->>'level')::integer,0)>=v_min_level
      ) then
        raise exception 'Для черты «%» требуется другая черта на уровне не ниже %',
          v_catalog.name,v_min_level using errcode='23514';
      end if;
    end loop;

    foreach v_incompatible_id in array v_catalog.incompatible_trait_ids
    loop
      if exists (
        select 1 from jsonb_array_elements(
          coalesce(new.data->'advantages','[]'::jsonb) ||
          coalesce(new.data->'disadvantages','[]'::jsonb)
        ) active(value)
        where active.value->>'catalog_id'=v_incompatible_id::text
          and coalesce((active.value->>'level')::integer,0)>0
      ) then
        raise exception 'Черта «%» несовместима с другой активной чертой персонажа',v_catalog.name
          using errcode='23514';
      end if;
    end loop;
  end loop;
  return new;
end
$guard$;

drop trigger if exists guard_character_trait_requirements on public.characters;
create trigger guard_character_trait_requirements
before update of data on public.characters
for each row execute function public.guard_character_trait_requirements();

revoke all on function public.save_campaign_trait_catalog_entry_v3(uuid,uuid,text,text,text,text,integer,integer,text,jsonb,jsonb,uuid[]) from public,anon,authenticated;
grant execute on function public.save_campaign_trait_catalog_entry_v3(uuid,uuid,text,text,text,text,integer,integer,text,jsonb,jsonb,uuid[]) to authenticated,service_role;
revoke all on function public.guard_character_trait_requirements() from public,anon,authenticated;
grant execute on function public.guard_character_trait_requirements() to service_role;

commit;
