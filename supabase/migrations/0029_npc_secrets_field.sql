-- 0029: keep NPC secrets as a separate GM-only material field.
begin;

alter table public.campaign_materials
 drop constraint campaign_materials_payload_fields;

update public.campaign_materials
set payload = jsonb_set(
  payload,
  '{secrets}',
  payload #> '{stat_block,secrets}',
  true
) || jsonb_build_object(
  'stat_block',
  (payload->'stat_block') - 'secrets'
)
where material_type='npc'
  and jsonb_typeof(payload->'stat_block')='object'
  and payload->'stat_block' ? 'secrets'
  and not (payload ? 'secrets');

alter table public.campaign_materials
 add constraint campaign_materials_payload_fields check (
  (material_type='npc' and payload - array['name','description','appearance','role','faction','location','gm_notes','secrets','stat_block','portrait_path'] = '{}'::jsonb)
  or (material_type='location' and payload - array['name','description','region','gm_notes','secrets'] = '{}'::jsonb)
  or (material_type='note' and payload - array['body','category','gm_notes'] = '{}'::jsonb)
  or (material_type='map' and payload - array['description','region','gm_notes','storage_path'] = '{}'::jsonb)
 );

-- Secrets remain excluded from the player-visible allowlist.
update public.campaign_materials
set visible_fields = array(
  select f from unnest(visible_fields) f
  where f = any(array['name','description','appearance','role','faction','location','portrait_path']::text[])
)
where material_type='npc';

commit;
