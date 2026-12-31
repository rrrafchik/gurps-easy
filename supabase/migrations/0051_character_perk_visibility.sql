-- 0051: honor the perks visibility flag in character sheet reads.
begin;

create or replace function public.get_character_sheet(p_character_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
 v_character public.characters%rowtype;
 v_can_see_all boolean;
 v_data jsonb;
 v_general_visible boolean;
begin
 select c.* into v_character from public.characters c
 where c.id=p_character_id and c.archived_at is null;
 if not found or not app.is_member(v_character.campaign_id) then return null; end if;
 v_can_see_all:=v_character.owner_id=auth.uid()
  or app.has_permission(v_character.campaign_id,'character.manage');
 v_general_visible:=v_can_see_all or v_character.visible_sections->>'general'='true';
 v_data:=v_character.data;
 if not v_can_see_all then
  if v_character.visible_sections->>'general'='false' then v_data:=v_data-'background'; end if;
  if v_character.visible_sections->>'attributes'='false' then
   v_data:=v_data-'attributes'-'secondary_adjustments'-'secondary_manual_adjustments';
  end if;
  if v_character.visible_sections->>'skills'='false' then
   v_data:=v_data-'skills';
   if jsonb_typeof(v_data#>'{combat,quick_access}')='object' then
    v_data:=jsonb_set(v_data,'{combat,quick_access}',(v_data#>'{combat,quick_access}')-'skills');
   end if;
  end if;
  if v_character.visible_sections->>'advantages'='false' then v_data:=v_data-'advantages'; end if;
  if v_character.visible_sections->>'disadvantages'='false' then v_data:=v_data-'disadvantages'; end if;
  if v_character.visible_sections->>'quirks'='false' then v_data:=v_data-'quirks'; end if;
  if v_character.visible_sections->>'perks'='false' then v_data:=v_data-'perks'; end if;
  if v_character.visible_sections->>'combat'='false' then v_data:=v_data-'combat'; end if;
  if v_character.visible_sections->>'equipment'='false' then
   v_data:=v_data-'equipment';
   if jsonb_typeof(v_data#>'{combat,quick_access}')='object' then
    v_data:=jsonb_set(v_data,'{combat,quick_access}',(v_data#>'{combat,quick_access}')-'weapons');
   end if;
  end if;
  if v_character.visible_sections->>'notes'='false' then v_data:=v_data-'notes'; end if;
 end if;
 return jsonb_build_object(
  'id',v_character.id,'campaign_id',v_character.campaign_id,'owner_id',v_character.owner_id,
  'name',case when v_general_visible then v_character.name else 'Персонаж · личность скрыта' end,
  'concept',case when v_general_visible then v_character.concept else '' end,
  'data',v_data,'visible_sections',v_character.visible_sections,
  'version',v_character.version,'created_at',v_character.created_at,'updated_at',v_character.updated_at
 );
end $$;

revoke all on function public.get_character_sheet(uuid) from public,anon;
grant execute on function public.get_character_sheet(uuid) to authenticated,service_role;

commit;
