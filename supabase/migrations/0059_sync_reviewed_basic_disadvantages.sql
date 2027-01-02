-- 0059: synchronize only the independently source-reviewed Basic Set entries.
-- Clueless and Colorblindness are updated independently. Other entries are
-- deliberately excluded until their variant/mechanics review is complete.
-- Fresh CI databases without manually seeded global-library rows remain a no-op.
begin;

do $$
declare
 v_name text;
 v_total integer;
 v_active integer;
 v_id uuid;
begin
 foreach v_name in array array['Clueless','Colorblindness'] loop
  select count(*),count(*) filter(where archived_at is null),
         (array_agg(id) filter(where archived_at is null))[1]
   into v_total,v_active,v_id
  from public.global_library_entries
  where entry_type='disadvantage'
    and lower(btrim(name_original))=lower(v_name)
    and is_homebrew=false;

  if v_total=0 then
   raise notice '0059: % absent; skipped',v_name;
  elsif v_total<>1 or v_active<>1 or v_id is null then
   raise exception '0059 aborted: expected one unique active canonical non-Homebrew row for %, found total %, active %',v_name,v_total,v_active;
  elsif exists(
   select 1
   from public.characters c
   cross join lateral (
    select value from jsonb_array_elements(
     case when jsonb_typeof(c.data->'advantages')='array' then c.data->'advantages' else '[]'::jsonb end
    )
    union all
    select value from jsonb_array_elements(
     case when jsonb_typeof(c.data->'disadvantages')='array' then c.data->'disadvantages' else '[]'::jsonb end
    )
    union all
    select value from jsonb_array_elements(
     case when jsonb_typeof(c.data->'perks')='array' then c.data->'perks' else '[]'::jsonb end
    )
   ) used_trait
   where used_trait.value->>'library_entry_id'=v_id::text
  ) or exists(
   select 1 from public.character_global_trait_operations o
   where o.library_entry_id=v_id
  ) then
   raise exception '0059 aborted: % has current or historical character references; preserve the used mechanics and create a new library version',v_name;
  end if;
 end loop;
end $$;

update public.global_library_entries
set summary='Персонаж не понимает шуток, направленных на него, и образных выражений; получает +4 к сопротивлению Сексапильности, -4 к Хорошим манерам, а большинство людей реагирует с -2.',
 description='Персонаж не понимает шуток, объектом которых является сам, и не чувствует попыток соблазнения (+4 к сопротивлению Сексапильности). Смысл образных выражений и тонкое обхождение ему недоступны (-4 к Хорошим манерам). Большинство людей реагирует с -2. Чтобы понять, что шутят именно над ним, нужна проверка ИН-4. Это не означает отсутствия чувства юмора или общей доверчивости.',
 rules_data='{"kind":"mental","levels":false,"cp_value":-10,"notes":["Не путать с отсутствием чувства юмора.","Некоторые ситуации дают бонусы к сопротивлению обольщению, указанные в описании."],"effects":{"sex_appeal_resistance":4,"etiquette":-4,"reaction":-2},"reaction":-2,"source_status":"verified_text"}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and lower(btrim(name_original))='clueless' and is_homebrew=false
and exists(
 select 1 from public.global_library_entries
 where entry_type='disadvantage' and lower(btrim(name_original))='clueless'
 and archived_at is null and is_homebrew=false
);

update public.global_library_entries
set summary='Персонаж не различает цвета, что затрудняет задачи, где важна цветовая информация.',
 description='Персонаж полностью не различает цвета. Мастер учитывает это в задачах, где необходимо распознавать цветовые обозначения, сигналы или предметы. Персонаж получает -1 к большинству проверок Рисования, Химии, Вождения, Торгового дела, Пилотирования и Следопыта.',
 rules_data='{"kind":"physical","levels":false,"cp_value":-10,"skill_modifiers":{"artist":-1,"chemistry":-1,"driving":-1,"merchant":-1,"piloting":-1,"tracking":-1},"source_status":"verified_text"}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and lower(btrim(name_original))='colorblindness' and is_homebrew=false
and exists(
 select 1 from public.global_library_entries
 where entry_type='disadvantage' and lower(btrim(name_original))='colorblindness'
 and archived_at is null and is_homebrew=false
);

commit;
