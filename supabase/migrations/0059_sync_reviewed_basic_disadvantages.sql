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
 foreach v_name in array array['Clueless','Colorblindness','Bad Smell','Code of Honor','Cold-Blooded','Lunacy'] loop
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


update public.global_library_entries
set summary='Персонаж источает отталкивающий запах; большинство людей и животных реагирует с -2. Парфюмерия может скрыть запах, но сама вызывает такой же штраф.',
 description='Персонаж источает отталкивающий запах, от которого невозможно избавиться. Большинство людей и животных реагирует с -2. Запах можно скрыть парфюмерией, но потребуется такое количество, что сама парфюмерия вызовет тот же штраф к реакции.',
 rules_data='{"kind":"physical","levels":false,"cp_value":-10,"reaction":-2,"concealable_with_perfume":true,"source_status":"verified_text","perfume_causes_same_reaction_penalty":true}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and lower(btrim(name_original))='bad smell' and is_homebrew=false
and exists(select 1 from public.global_library_entries where entry_type='disadvantage' and lower(btrim(name_original))='bad smell' and archived_at is null and is_homebrew=false);

update public.global_library_entries
set summary='Персонаж постоянно следует принципам чести и готов рисковать, чтобы избежать бесчестия. Стоимость зависит от строгости и сферы действия кодекса.',
 description='Персонаж гордится набором принципов, которым следует постоянно, и готов рисковать, чтобы избежать бесчестия. Это не то же самое, что Служба или Чувство долга: риск по соображениям чести — личный выбор. Цена определяется строгостью и сферой действия: неформальный кодекс только среди равных — -5 CP; формальный кодекс только среди равных — -10 CP; формальный кодекс, действующий постоянно или требующий самоубийства при нарушении, — -15 CP. Конкретное содержание кодекса обязательно описывается; приведённые в Basic Set пиратский, джентльменский, солдатский и рыцарский кодексы — примеры, а не исчерпывающий список.',
 rules_data='{"kind":"mental","levels":false,"cp_value_options":[-5,-10,-15],"pricing_rubric":[{"id":"informal_peers","cp_value":-5},{"id":"formal_peers","cp_value":-10},{"id":"formal_always_or_suicide","cp_value":-15}],"examples":["pirate","gentleman","soldier","knightly"],"requires_custom_description":true,"source_status":"verified_text"}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and lower(btrim(name_original))='code of honor' and is_homebrew=false
and exists(select 1 from public.global_library_entries where entry_type='disadvantage' and lower(btrim(name_original))='code of honor' and archived_at is null and is_homebrew=false);

update public.global_library_entries
set summary='Температура тела зависит от окружающей среды. Холод снижает Ловкость и Базовую Скорость; сильный холод может причинить повреждения.',
 description='Температура тела персонажа изменяется вместе с температурой окружающей среды. Он получает +2 к проверкам ЗД против температурных эффектов и потребляет лишь треть обычного количества пищи. После 30 минут в холодной среде (или часа при наличии Устойчивости к температуре) за каждые 10 °F (около 5,5 °C) ниже выбранного порога он получает -1 к Базовой Скорости и Ловкости. Ниже 32 °F (0 °C) требуется проверка ЗД; провал причиняет 1 ЕЖ повреждения. Тёплая одежда даёт +2 к этой проверке. Потерянные пункты Базовой Скорости и Ловкости восстанавливаются по одному в час в тёплой среде, в исключительно тёплой — вдвое быстрее. Порог 50 °F (около 10 °C) стоит -5 CP; порог 65 °F (около 20 °C) — -10 CP.',
 rules_data='{"kind":"physical","levels":false,"cp_value_options":[-5,-10],"variants":[{"id":"threshold_50f","threshold_f":50,"threshold_c_approx":10,"cp_value":-5},{"id":"threshold_65f","threshold_f":65,"threshold_c_approx":20,"cp_value":-10}],"temperature_resistance_bonus":2,"food_fraction":0.3333333333,"cold_exposure_minutes":30,"exposure_with_temperature_tolerance_minutes":60,"penalty_per_10f_below_threshold":{"basic_speed":-1,"dx":-1},"damage_check_below_f":32,"failure_damage_hp":1,"warm_clothing_ht_bonus":2,"recovery_per_hour":1,"source_status":"verified_text"}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and lower(btrim(name_original))='cold-blooded' and is_homebrew=false
and exists(select 1 from public.global_library_entries where entry_type='disadvantage' and lower(btrim(name_original))='cold-blooded' and archived_at is null and is_homebrew=false);

update public.global_library_entries
set summary='Лунные фазы влияют на настроение персонажа: полнолуние делает его эмоциональным и непостоянным, новолуние — пассивным, другие фазы меняют настроение.',
 description='Луна серьёзно влияет на характер персонажа. Во время полнолуния персонаж чрезвычайно эмоционален и непостоянен (-2 ко всем проверкам Воли и самоконтроля); в новолуние очень пассивен и временно получает недостаток Лень. Когда луна прибывает, персонаж сосредоточен и радостен; когда убывает — апатичен и немного раздражителен. Изменения настроения следует отыгрывать. Привязка фаз к календарю кампании остаётся решением Мастера и не должна автоматически вычисляться без выбранной календарной модели.',
 rules_data='{"kind":"mental","levels":false,"cp_value":-10,"phases":{"full_moon":{"will":-2,"self_control":-2},"new_moon":{"temporary_disadvantage":"Laziness"},"waxing":{"mood":"сосредоточен и радостен"},"waning":{"mood":"апатичен и немного раздражителен"}},"automation_note":"Фазы и временное получение Лени не автоматизировать до согласования календарной модели кампании.","source_status":"verified_text"}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and lower(btrim(name_original))='lunacy' and is_homebrew=false
and exists(select 1 from public.global_library_entries where entry_type='disadvantage' and lower(btrim(name_original))='lunacy' and archived_at is null and is_homebrew=false);

commit;
