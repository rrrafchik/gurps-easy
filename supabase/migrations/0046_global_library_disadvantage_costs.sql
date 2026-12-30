-- 0046: permit negative CP values for disadvantages only.
begin;

alter table public.global_library_entries
  drop constraint if exists global_library_entries_check;

alter table public.global_library_entries
  add constraint global_library_entries_cost_range_check
  check (
    (cost_mode in ('none','variable') and base_cost is null)
    or
    (cost_mode in ('fixed','per_level')
      and base_cost is not null
      and base_cost between
        case when entry_type='disadvantage' then -10000 else 0 end
        and
        case when entry_type='disadvantage' then 0 else 10000 end)
  );

create or replace function public.save_global_library_entry(
 p_entry_id uuid,p_entry_type text,p_name text,p_name_original text,p_summary text,p_description text,
 p_cost_mode text,p_base_cost integer,p_max_level integer,p_rules_data jsonb,p_tags text[],
 p_source text,p_source_page text,p_translation_credit text,p_license_note text,p_archived boolean default false
) returns public.global_library_entries
language plpgsql security definer set search_path=''
as $$
declare v public.global_library_entries%rowtype;
begin
 if auth.uid() is null then raise exception 'Для редактирования библиотеки необходимо войти' using errcode='42501'; end if;
 if p_entry_type not in ('skill','advantage','disadvantage','quirk','technique','spell','equipment','template','other')
 or p_name is null or length(btrim(p_name)) not between 1 and 160
 or coalesce(length(p_name_original),0)>160 or coalesce(length(p_summary),0)>2000
 or coalesce(length(p_description),0)>20000 or p_cost_mode not in ('none','fixed','per_level','variable')
 or (p_cost_mode in ('fixed','per_level') and (
   p_base_cost is null or p_base_cost < case when p_entry_type='disadvantage' then -10000 else 0 end
   or p_base_cost > case when p_entry_type='disadvantage' then 0 else 10000 end))
 or (p_cost_mode in ('none','variable') and p_base_cost is not null)
 or p_max_level not between 1 and 1000 or (p_cost_mode='fixed' and p_max_level<>1)
 or p_rules_data is null or jsonb_typeof(p_rules_data)<>'object'
 or cardinality(coalesce(p_tags,'{}'::text[]))>50
 or length(coalesce(p_source,''))>300 or length(coalesce(p_source_page,''))>100
 or length(coalesce(p_translation_credit,''))>300 or length(coalesce(p_license_note,''))>1000 then
  raise exception 'Некорректные данные элемента библиотеки' using errcode='22023';
 end if;
 if p_entry_type='quirk' and p_rules_data->>'cp_value' is distinct from '-1' then
  raise exception 'Причуда GURPS 4e должна иметь cp_value=-1' using errcode='22023';
 end if;
 if p_entry_type='disadvantage' and p_cost_mode in ('fixed','per_level') and p_base_cost>=0 then
  raise exception 'Недостаток должен иметь отрицательную стоимость CP' using errcode='22023';
 end if;
 if p_entry_type='advantage' and p_cost_mode in ('fixed','per_level') and p_base_cost<0 then
  raise exception 'Преимущество не может иметь отрицательную стоимость CP' using errcode='22023';
 end if;
 if p_entry_id is null then
  insert into public.global_library_entries(entry_type,name,name_original,summary,description,cost_mode,base_cost,max_level,rules_data,tags,source,source_page,translation_credit,license_note,is_homebrew,created_by)
  values(p_entry_type,btrim(p_name),coalesce(p_name_original,''),coalesce(p_summary,''),coalesce(p_description,''),p_cost_mode,p_base_cost,p_max_level,p_rules_data,coalesce(p_tags,'{}'),coalesce(p_source,''),coalesce(p_source_page,''),coalesce(p_translation_credit,''),coalesce(p_license_note,''),true,auth.uid()) returning * into v;
 else
  select * into v from public.global_library_entries where id=p_entry_id and created_by=auth.uid() and is_homebrew for update;
  if not found then raise exception 'Можно изменять только собственные материалы Homebrew' using errcode='42501'; end if;
  update public.global_library_entries set entry_type=p_entry_type,name=btrim(p_name),name_original=coalesce(p_name_original,''),
   summary=coalesce(p_summary,''),description=coalesce(p_description,''),cost_mode=p_cost_mode,base_cost=p_base_cost,max_level=p_max_level,
   rules_data=p_rules_data,tags=coalesce(p_tags,'{}'),source=coalesce(p_source,''),source_page=coalesce(p_source_page,''),
   translation_credit=coalesce(p_translation_credit,''),license_note=coalesce(p_license_note,''),
   archived_at=case when p_archived then now() else null end,updated_at=now()
  where id=p_entry_id returning * into v;
 end if;
 return v;
end $$;

commit;
