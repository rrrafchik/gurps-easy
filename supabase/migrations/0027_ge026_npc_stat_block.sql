-- 0027: consolidate NPC mechanics into one GM-only stat_block.
begin;

alter table public.campaign_materials
 drop constraint campaign_materials_payload_fields;

update public.campaign_materials
set payload = (
  (payload - array['stats','skills','advantages','disadvantages','abilities','equipment','secrets'])
  || case
    when payload ? 'stat_block' and jsonb_typeof(payload->'stat_block')='object'
      then jsonb_build_object('stat_block',
        (payload->'stat_block') || (payload - array['name','description','appearance','role','faction','location','gm_notes','stat_block','portrait_path']))
    when payload ?| array['stats','skills','advantages','disadvantages','abilities','equipment','secrets']
      then jsonb_build_object('stat_block',
        jsonb_strip_nulls(jsonb_build_object(
          'stats',payload->'stats','skills',payload->'skills',
          'advantages',payload->'advantages','disadvantages',payload->'disadvantages',
          'abilities',payload->'abilities','equipment',payload->'equipment','secrets',payload->'secrets')))
    else '{}'::jsonb
  end
)
where material_type='npc'
  and (payload ?| array['stats','skills','advantages','disadvantages','abilities','equipment','secrets']
       or payload ? 'stat_block');

alter table public.campaign_materials
 add constraint campaign_materials_payload_fields check (
  (material_type='npc' and payload - array['name','description','appearance','role','faction','location','gm_notes','stat_block','portrait_path'] = '{}'::jsonb)
  or (material_type='location' and payload - array['name','description','region','gm_notes','secrets'] = '{}'::jsonb)
  or (material_type='note' and payload - array['body','category','gm_notes'] = '{}'::jsonb)
  or (material_type='map' and payload - array['description','region','gm_notes','storage_path'] = '{}'::jsonb)
 );

-- stat_block is deliberately absent from the player-visible allowlist.
update public.campaign_materials set visible_fields = array(select f from unnest(visible_fields) f where f = any(array['name','description','appearance','role','faction','location','portrait_path']::text[])) where material_type='npc';

alter table public.campaign_materials
 drop constraint campaign_materials_visibility_fields;
alter table public.campaign_materials
 add constraint campaign_materials_visibility_fields check (
  visible_fields <@ case material_type
   when 'npc' then array['name','description','appearance','role','faction','location','portrait_path']::text[]
   when 'location' then array['name','description','region']::text[]
   when 'note' then array['body','category']::text[]
   when 'map' then array['description','region']::text[]
  end
 );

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
  when 'npc' then array['name','description','appearance','role','faction','location','portrait_path']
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
commit;
