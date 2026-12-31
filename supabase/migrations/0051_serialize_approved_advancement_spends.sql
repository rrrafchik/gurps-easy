-- 0051: serialize GM-approved advancement spends with all other CP operations.
begin;

create or replace function public.review_character_advancement(
 p_request_id uuid,p_approve boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_request public.character_advancement_requests%rowtype;
 v_character public.characters%rowtype;
 v_balance integer;
begin
 select * into v_request from public.character_advancement_requests where id=p_request_id for update;
 if not found or not app.has_permission(v_request.campaign_id,'character.manage') then
  raise exception 'Недостаточно прав или заявка не найдена' using errcode='42501';
 end if;
 if v_request.status<>'pending' then raise exception 'Заявка уже рассмотрена' using errcode='22023'; end if;

 if p_approve then
  -- Every operation that reads/spends CP must lock the character first.
  -- This serializes approval with perk, trait, attribute and skill purchases.
  select * into v_character from public.characters
  where id=v_request.character_id and campaign_id=v_request.campaign_id and archived_at is null
  for update;
  if not found then
   raise exception 'Персонаж не найден или архивирован' using errcode='22023';
  end if;
  select coalesce(sum(delta),0) into v_balance
  from public.character_point_ledger where character_id=v_request.character_id;
  if v_balance<v_request.cost then
   raise exception 'Недостаточно свободных очков персонажа' using errcode='22023';
  end if;
  insert into public.character_point_ledger(campaign_id,character_id,actor_id,entry_type,category,delta,description)
  values(v_request.campaign_id,v_request.character_id,auth.uid(),'spend',v_request.category,-v_request.cost,v_request.description);
 end if;

 update public.character_advancement_requests
 set status=case when p_approve then 'approved' else 'rejected' end,
  reviewed_by=auth.uid(),reviewed_at=now()
 where id=p_request_id returning * into v_request;
 return jsonb_build_object('id',v_request.id,'status',v_request.status,'reviewed_at',v_request.reviewed_at);
end $$;

revoke all on function public.review_character_advancement(uuid,boolean) from public,anon,authenticated;
grant execute on function public.review_character_advancement(uuid,boolean) to authenticated,service_role;

commit;
