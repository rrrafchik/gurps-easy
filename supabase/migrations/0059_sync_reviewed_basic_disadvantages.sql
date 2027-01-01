-- 0059: synchronize six reviewed Basic Set disadvantage descriptions.
-- Guarded data-only update. Does not alter identity, CP cost, or levels.
-- Fresh CI databases may not yet contain manually seeded global-library rows; in that case this migration is intentionally a no-op.
begin;

do $$
declare
 v_count integer;
begin
 select count(*) into v_count
 from public.global_library_entries e
 where e.entry_type='disadvantage'
 and e.name_original in ('Bad Smell','Clueless','Code of Honor','Cold-Blooded','Colorblindness','Lunacy')
 and e.archived_at is null
 and e.is_homebrew=false;
 if v_count=0 then
  raise notice '0059 skipped: reviewed library entries are not seeded in this database';
  return;
 end if;
 if v_count<>6 then
  raise exception '0059 aborted: expected six canonical disadvantage rows or none, found %',v_count;
 end if;

 if exists(
  select 1
  from public.characters c
  cross join lateral (
   select value from jsonb_array_elements(case when jsonb_typeof(c.data->'advantages')='array' then c.data->'advantages' else '[]'::jsonb end)
   union all
   select value from jsonb_array_elements(case when jsonb_typeof(c.data->'disadvantages')='array' then c.data->'disadvantages' else '[]'::jsonb end)
   union all
   select value from jsonb_array_elements(case when jsonb_typeof(c.data->'perks')='array' then c.data->'perks' else '[]'::jsonb end)
  ) trait
  where trait.value->>'library_entry_id' in (
   '1f1339cf-6fba-44d9-9557-2455539f8a62',
   '173c8226-7de3-4cbe-848f-6757224e8500',
   '7fc4c8eb-6679-4faf-a755-cec33dfdf26d',
   'a8e78267-4868-4441-8378-1ab6bc1b4900',
   'af78c654-8c91-4662-8be2-6b165097bdb5',
   'a2d3fc28-d020-44c1-8688-c9029d48210b'
  )
 ) or exists(
  select 1 from public.character_global_trait_operations
  where library_entry_id in (
   '1f1339cf-6fba-44d9-9557-2455539f8a62',
   '173c8226-7de3-4cbe-848f-6757224e8500',
   '7fc4c8eb-6679-4faf-a755-cec33dfdf26d',
   'a8e78267-4868-4441-8378-1ab6bc1b4900',
   'af78c654-8c91-4662-8be2-6b165097bdb5',
   'a2d3fc28-d020-44c1-8688-c9029d48210b'
  )
 ) then
  raise exception '0059 aborted: at least one entry is referenced by current or historical character data';
 end if;
end $$;

update public.global_library_entries
set summary='Персонаж источает отталкивающий запах; большинство людей и животных реагирует с -2. Парфюмерия может скрыть запах, но сама вызывает такой же штраф.',
 description='Персонаж источает отталкивающий запах. Большинство людей и животных реагирует с -2. Запах можно скрыть парфюмерией, но потребуется такое количество, что сама парфюмерия вызовет тот же штраф к реакции.',
 rules_data='{"kind":"physical","levels":false,"cp_value":-10,"reaction":-2,"concealable_with_perfume":true,"source_status":"verified_text","perfume_causes_same_reaction_penalty":true}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and name_original='Bad Smell' and is_homebrew=false;

update public.global_library_entries
set summary='Персонаж не понимает шуток, направленных на него, и образных выражений; получает +4 к сопротивлению Сексапильности, -4 к Хорошим манерам, а большинство людей реагирует с -2.',
 description='Персонаж не понимает шуток, объектом которых является сам, и не чувствует попыток соблазнения (+4 к сопротивлению Сексапильности). Смысл образных выражений и тонкое обхождение ему недоступны (-4 к Хорошим манерам). Большинство людей реагирует с -2. Чтобы понять, что шутят именно над ним, нужна проверка ИН-4. Это не означает отсутствия чувства юмора или общей доверчивости.',
 rules_data='{"kind":"mental","levels":false,"cp_value":-10,"notes":["Не путать с отсутствием чувства юмора.","Некоторые ситуации дают бонусы к сопротивлению обольщению, указанные в описании."],"effects":{"sex_appeal_resistance":4,"etiquette":-4,"reaction":-2},"reaction":-2,"source_status":"verified_text"}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and name_original='Clueless' and is_homebrew=false;

update public.global_library_entries
set summary='Персонаж следует строгому набору принципов, которые могут вынуждать его идти на риск и принимать невыгодные решения.',
 description='Персонаж постоянно следует принципам чести и готов рисковать, чтобы избежать бесчестия. Стоимость определяется строгостью и сферой действия: неформальный кодекс только среди равных — -5 CP; формальный кодекс только среди равных — -10 CP; формальный кодекс, действующий постоянно или требующий самоубийства при нарушении, — -15 CP. Конкретное содержание кодекса обязательно описывается.',
 rules_data='{"kind":"mental","levels":false,"cp_value_options":[-5,-10,-15],"variants":[{"id":"informal_peers","name":"Неформальный, среди равных","cp_value":-5},{"id":"formal_peers","name":"Формальный, среди равных","cp_value":-10},{"id":"formal_always_or_suicide","name":"Формальный, постоянный или требующий самоубийства при нарушении","cp_value":-15}],"requires_custom_description":true,"source_status":"verified_text"}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and name_original='Code of Honor' and is_homebrew=false;

update public.global_library_entries
set summary='Температура тела зависит от окружающей среды. Ниже выбранного порога холод снижает Ловкость и Базовую Скорость; сильный холод может причинить повреждения.',
 description='Температура тела персонажа изменяется вместе с температурой окружающей среды. Он получает +2 к проверкам ЗД против температурных эффектов и потребляет лишь треть обычного количества пищи. После 30 минут в холодной среде (или часа при наличии Устойчивости к температуре) за каждые 10 °F (около 5,5 °C) ниже выбранного порога он получает -1 к Базовой Скорости и Ловкости. Ниже 32 °F (0 °C) требуется проверка ЗД; провал причиняет 1 ЕЖ повреждения. Тёплая одежда даёт +2 к этой проверке. Потерянные пункты Базовой Скорости и Ловкости восстанавливаются по одному в час в тёплой среде, в исключительно тёплой — вдвое быстрее. Порог 50 °F (около 10 °C) стоит -5 CP; порог 65 °F (около 20 °C) — -10 CP.',
 rules_data='{"kind":"physical","levels":false,"cp_value_options":[-5,-10],"variants":[{"id":"threshold_50f","name":"Порог 50 °F (около 10 °C)","threshold_f":50,"threshold_c_approx":10,"cp_value":-5},{"id":"threshold_65f","name":"Порог 65 °F (около 20 °C)","threshold_f":65,"threshold_c_approx":20,"cp_value":-10}],"temperature_thresholds_require_source_review":false,"source_status":"verified_text"}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and name_original='Cold-Blooded' and is_homebrew=false;

update public.global_library_entries
set summary='Персонаж не различает цвета, что затрудняет задачи, где важна цветовая информация.',
 description='Персонаж полностью не различает цвета. Мастер учитывает это в задачах, где необходимо распознавать цветовые обозначения, сигналы или предметы. Персонаж получает -1 к большинству проверок Рисования, Химии, Вождения, Торгового дела, Пилотирования и Следопыта.',
 rules_data='{"kind":"physical","levels":false,"cp_value":-10,"skill_modifiers":{"artist":-1,"chemistry":-1,"driving":-1,"merchant":-1,"piloting":-1,"tracking":-1},"source_status":"verified_text"}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and name_original='Colorblindness' and is_homebrew=false;

update public.global_library_entries
set summary='Лунные фазы влияют на настроение персонажа: в полнолуние он эмоционален и непостоянен, в новолуние пассивен, при прибывающей луне сосредоточен и радостен, при убывающей — апатичен и раздражителен.',
 description='Луна серьёзно влияет на характер персонажа. Во время полнолуния он чрезвычайно эмоционален и непостоянен (-2 ко всем проверкам Воли и самоконтроля); в новолуние очень пассивен и временно получает недостаток Лень. Когда луна прибывает, персонаж сосредоточен и радостен; когда убывает — апатичен и немного раздражителен. Эти изменения настроения следует отыгрывать.',
 rules_data='{"kind":"mental","levels":false,"cp_value":-10,"source_status":"verified_text","phases":{"full_moon":{"will":-2,"self_control":-2},"new_moon":{"temporary_disadvantage":"Laziness"},"waxing":{"mood":"сосредоточен и радостен"},"waning":{"mood":"апатичен и немного раздражителен"}},"automation_note":"Фазы и временное получение Лени не автоматизировать до согласования календарной модели кампании."}'::jsonb,
 updated_at=now()
where entry_type='disadvantage' and name_original='Lunacy' and is_homebrew=false;

commit;
