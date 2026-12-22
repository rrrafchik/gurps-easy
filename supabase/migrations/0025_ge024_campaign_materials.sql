-- 0025: GE-024 shared campaign materials with server-side field projections.
begin;

create table public.campaign_materials (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 material_type text not null check (material_type in ('npc','location','note','map')),
 title text not null check (char_length(btrim(title)) between 1 and 160),
 payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload)='object'),
 visible_to_players boolean not null default false,
 visible_fields text[] not null default '{}',
 created_by uuid not null references public.profiles(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 archived_at timestamptz,
 constraint campaign_materials_payload_fields check (
  (material_type='npc' and payload - array['name','description','appearance','role','faction','location','gm_notes','stats','skills','advantages','disadvantages','abilities','equipment','secrets','portrait_path'] = '{}'::jsonb)
  or (material_type='location' and payload - array['name','description','region','gm_notes','secrets'] = '{}'::jsonb)
  or (material_type='note' and payload - array['body','category','gm_notes'] = '{}'::jsonb)
  or (material_type='map' and payload - array['description','region','gm_notes','storage_path'] = '{}'::jsonb)
 ),
 constraint campaign_materials_visibility_fields check (
  visible_fields <@ case material_type
   when 'npc' then array['name','description','appearance','role','faction','location','stats','skills','advantages','disadvantages','abilities','equipment','portrait_path']::text[]
   when 'location' then array['name','description','region']::text[]
   when 'note' then array['body','category']::text[]
   when 'map' then array['description','region']::text[]
  end
 )
);
create index campaign_materials_campaign_idx on public.campaign_materials(campaign_id,material_type,updated_at desc) where archived_at is null;
alter table public.campaign_materials enable row level security;
revoke all on public.campaign_materials from anon,authenticated;
grant all on public.campaign_materials to service_role;

create or replace function public.list_campaign_materials(p_campaign_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_manager boolean; v_result jsonb;
begin
 if auth.uid() is null or not app.is_member(p_campaign_id) then return null; end if;
 v_manager:=app.has_permission(p_campaign_id,'character.manage');
 select coalesce(jsonb_agg(
  case when v_manager then jsonb_build_object(
   'id',m.id,'campaign_id',m.campaign_id,'type',m.material_type,'title',m.title,
   'payload',m.payload,'visible_to_players',m.visible_to_players,'visible_fields',to_jsonb(m.visible_fields),
   'created_at',m.created_at,'updated_at',m.updated_at
  ) else jsonb_build_object(
   'id',m.id,'campaign_id',m.campaign_id,'type',m.material_type,'title',m.title,
   'payload',(select coalesce(jsonb_object_agg(k.key,k.value),'{}'::jsonb)
      from jsonb_each(m.payload) k where k.key=any(m.visible_fields)),
   'created_at',m.created_at,'updated_at',m.updated_at
  ) end order by m.updated_at desc),'[]'::jsonb)
 into v_result from public.campaign_materials m
 where m.campaign_id=p_campaign_id and m.archived_at is null
 and (v_manager or m.visible_to_players);
 return v_result;
end $$;

create or replace function public.save_campaign_material(
 p_campaign_id uuid,p_material_id uuid,p_type text,p_title text,p_payload jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_material public.campaign_materials%rowtype;
begin
 if auth.uid() is null or not app.has_permission(p_campaign_id,'character.manage') then
  raise exception 'Недостаточно прав для управления материалами' using errcode='42501';
 end if;
 if p_type not in ('npc','location','note','map') or jsonb_typeof(p_payload) is distinct from 'object'
  or char_length(btrim(coalesce(p_title,''))) not between 1 and 160
  or pg_catalog.octet_length(p_payload::text)>32768 then
  raise exception 'Некорректный материал или превышен лимит 32 КБ' using errcode='22023';
 end if;
 if p_material_id is null then
  insert into public.campaign_materials(campaign_id,material_type,title,payload,created_by)
  values(p_campaign_id,p_type,btrim(p_title),p_payload,auth.uid()) returning * into v_material;
 else
  update public.campaign_materials set material_type=p_type,title=btrim(p_title),payload=p_payload,updated_at=now()
   where id=p_material_id and campaign_id=p_campaign_id and archived_at is null returning * into v_material;
  if not found then raise exception 'Материал не найден' using errcode='P0002'; end if;
 end if;
 return jsonb_build_object('id',v_material.id,'type',v_material.material_type,'title',v_material.title,'payload',v_material.payload,
  'visible_to_players',v_material.visible_to_players,'visible_fields',to_jsonb(v_material.visible_fields));
end $$;

create or replace function public.set_campaign_material_visibility(
 p_campaign_id uuid,p_material_id uuid,p_visible boolean,p_fields text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_material public.campaign_materials%rowtype; v_allowed text[];
begin
 if auth.uid() is null or not app.has_permission(p_campaign_id,'character.manage') then
  raise exception 'Недостаточно прав для изменения видимости' using errcode='42501';
 end if;
 select * into v_material from public.campaign_materials
  where id=p_material_id and campaign_id=p_campaign_id and archived_at is null for update;
 if not found then raise exception 'Материал не найден' using errcode='P0002'; end if;
 v_allowed:=case v_material.material_type
  when 'npc' then array['name','description','appearance','role','faction','location','stats','skills','advantages','disadvantages','abilities','equipment','portrait_path']
  when 'location' then array['name','description','region']
  when 'note' then array['body','category']
  when 'map' then array['description','region'] end;
 if p_fields is null or not (p_fields <@ v_allowed) then
  raise exception 'Недопустимые поля видимости' using errcode='22023';
 end if;
 update public.campaign_materials set visible_to_players=p_visible,
  visible_fields=case when p_visible then p_fields else '{}'::text[] end,updated_at=now()
 where id=p_material_id returning * into v_material;
 return jsonb_build_object('id',v_material.id,'visible_to_players',v_material.visible_to_players,'visible_fields',to_jsonb(v_material.visible_fields));
end $$;

create or replace function public.archive_campaign_material(p_campaign_id uuid,p_material_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not app.has_permission(p_campaign_id,'character.manage') then
  raise exception 'Недостаточно прав для удаления материала' using errcode='42501';
 end if;
 update public.campaign_materials set archived_at=now(),visible_to_players=false,visible_fields='{}',updated_at=now()
 where id=p_material_id and campaign_id=p_campaign_id and archived_at is null;
 return found;
end $$;

revoke all on function public.list_campaign_materials(uuid) from public,anon;
revoke all on function public.save_campaign_material(uuid,uuid,text,text,jsonb) from public,anon;
revoke all on function public.set_campaign_material_visibility(uuid,uuid,boolean,text[]) from public,anon;
revoke all on function public.archive_campaign_material(uuid,uuid) from public,anon;
grant execute on function public.list_campaign_materials(uuid) to authenticated;
grant execute on function public.save_campaign_material(uuid,uuid,text,text,jsonb) to authenticated;
grant execute on function public.set_campaign_material_visibility(uuid,uuid,boolean,text[]) to authenticated;
grant execute on function public.archive_campaign_material(uuid,uuid) to authenticated;
commit;
