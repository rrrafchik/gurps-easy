-- 0024: allow players to initiate their own attribute checks with server-derived targets.
begin;
create or replace function public.create_self_attribute_roll(
 p_session_id uuid, p_character_id uuid, p_attribute text,
 p_public_modifier integer default 0, p_idempotency_key uuid default gen_random_uuid()
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_session public.game_sessions%rowtype; v_character public.characters%rowtype;
 v_target integer; v_label text; v_id uuid;
begin
 if auth.uid() is null or p_attribute not in ('st','dx','iq','ht')
   or p_public_modifier not between -30 and 30 or p_idempotency_key is null then
   raise exception 'Некорректная проверка характеристики' using errcode='22023';
 end if;
 select s.* into v_session from public.game_sessions s
  where s.id=p_session_id and s.status='active' and app.is_member(s.campaign_id);
 if not found then raise exception 'Активная сессия недоступна' using errcode='42501'; end if;
 select c.* into v_character from public.characters c
  where c.id=p_character_id and c.campaign_id=v_session.campaign_id
   and c.owner_id=auth.uid() and c.archived_at is null;
 if not found then raise exception 'Можно бросать только за своего персонажа' using errcode='42501'; end if;
 if not (v_character.data->'attributes' ? p_attribute)
   or (v_character.data->'attributes'->>p_attribute) !~ '^[0-9]{1,2}$' then
   raise exception 'Характеристика отсутствует или имеет неверный формат' using errcode='22023';
 end if;
 v_target:=(v_character.data->'attributes'->>p_attribute)::integer;
 if v_target not between 1 and 30 then raise exception 'Значение характеристики вне допустимого диапазона' using errcode='22023'; end if;
 v_label:=case p_attribute when 'st' then 'Сила' when 'dx' then 'Ловкость' when 'iq' then 'Интеллект' else 'Здоровье' end;
 insert into public.roll_requests(session_id,character_id,created_by,idempotency_key,
   source_type,source_label,base_target,public_modifier)
 values(p_session_id,p_character_id,auth.uid(),p_idempotency_key,
   'attribute',v_label,v_target,p_public_modifier)
 on conflict(session_id,created_by,idempotency_key) do nothing returning id into v_id;
 if v_id is null then
   select id into v_id from public.roll_requests where session_id=p_session_id
    and created_by=auth.uid() and idempotency_key=p_idempotency_key;
 end if;
 return jsonb_build_object('id',v_id,'status','pending');
end $$;
revoke all on function public.create_self_attribute_roll(uuid,uuid,text,integer,uuid) from public,anon;
grant execute on function public.create_self_attribute_roll(uuid,uuid,text,integer,uuid) to authenticated;
commit;
