-- 0042: one site-wide library for GURPS and Homebrew entries.
begin;

create table public.global_library_entries (
  id uuid primary key default gen_random_uuid(),
  entry_type text not null check (entry_type in ('skill','advantage','disadvantage','technique','spell','equipment','template','other')),
  name text not null check (length(btrim(name)) between 1 and 160),
  name_original text not null default '' check (length(name_original)<=160),
  summary text not null default '' check (length(summary)<=2000),
  description text not null default '' check (length(description)<=20000),
  cost_mode text not null default 'none' check (cost_mode in ('none','fixed','per_level','variable')),
  base_cost integer,
  max_level integer not null default 1 check (max_level between 1 and 1000),
  rules_data jsonb not null default '{}'::jsonb check (jsonb_typeof(rules_data)='object'),
  tags text[] not null default '{}'::text[],
  source text not null default '' check (length(source)<=300),
  source_page text not null default '' check (length(source_page)<=100),
  translation_credit text not null default '' check (length(translation_credit)<=300),
  license_note text not null default '' check (length(license_note)<=1000),
  is_homebrew boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((cost_mode in ('none','variable') and base_cost is null) or (cost_mode in ('fixed','per_level') and base_cost between 0 and 10000)),
  check (cost_mode<>'fixed' or max_level=1)
);
create index global_library_entries_type_name_idx on public.global_library_entries(entry_type,lower(name)) where archived_at is null;
create index global_library_entries_tags_idx on public.global_library_entries using gin(tags);
create index global_library_entries_rules_data_idx on public.global_library_entries using gin(rules_data);

alter table public.global_library_entries enable row level security;
revoke all on public.global_library_entries from public,anon,authenticated;
grant select on public.global_library_entries to authenticated,service_role;
grant all on public.global_library_entries to service_role;

create or replace function public.list_global_library_entries(
 p_entry_type text default null,p_search text default null,p_include_archived boolean default false
) returns setof public.global_library_entries
language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'Для просмотра библиотеки необходимо войти' using errcode='42501'; end if;
 if p_entry_type is not null and p_entry_type not in ('skill','advantage','disadvantage','technique','spell','equipment','template','other') then
  raise exception 'Неизвестный тип элемента библиотеки' using errcode='22023';
 end if;
 return query select e.* from public.global_library_entries e
 where (p_entry_type is null or e.entry_type=p_entry_type)
 and (p_include_archived or e.archived_at is null)
 and (nullif(btrim(p_search),'') is null or e.name ilike '%'||btrim(p_search)||'%'
   or e.name_original ilike '%'||btrim(p_search)||'%' or e.summary ilike '%'||btrim(p_search)||'%'
   or exists(select 1 from unnest(e.tags) tag where tag ilike '%'||btrim(p_search)||'%'))
 order by e.entry_type,lower(e.name),e.id limit 500;
end $$;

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
 if p_entry_type is null or p_entry_type not in ('skill','advantage','disadvantage','technique','spell','equipment','template','other')
 or p_name is null or length(btrim(p_name)) not between 1 and 160
 or coalesce(length(p_name_original),0)>160 or coalesce(length(p_summary),0)>2000
 or coalesce(length(p_description),0)>20000 or p_cost_mode is null or p_cost_mode not in ('none','fixed','per_level','variable')
 or (p_cost_mode in ('fixed','per_level') and p_base_cost not between 0 and 10000)
 or (p_cost_mode in ('none','variable') and p_base_cost is not null)
 or p_max_level is null or p_max_level not between 1 and 1000 or (p_cost_mode='fixed' and p_max_level<>1)
 or p_rules_data is null or jsonb_typeof(p_rules_data)<>'object'
 or cardinality(coalesce(p_tags,'{}'::text[]))>50
 or length(coalesce(p_source,''))>300 or length(coalesce(p_source_page,''))>100
 or length(coalesce(p_translation_credit,''))>300 or length(coalesce(p_license_note,''))>1000 then
  raise exception 'Некорректные данные элемента библиотеки' using errcode='22023';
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

revoke all on function public.list_global_library_entries(text,text,boolean) from public,anon;
revoke all on function public.save_global_library_entry(uuid,text,text,text,text,text,text,integer,integer,jsonb,text[],text,text,text,text,boolean) from public,anon;
grant execute on function public.list_global_library_entries(text,text,boolean) to authenticated,service_role;
grant execute on function public.save_global_library_entry(uuid,text,text,text,text,text,text,integer,integer,jsonb,text[],text,text,text,text,boolean) to authenticated,service_role;
commit;
