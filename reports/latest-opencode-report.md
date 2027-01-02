# Отчёт — GE-027.11: трассировка summary truncation через live Supabase/API/UI

## 1. Live DB — подтверждённое состояние

Supabase project gurps-easy (ref ayoihlurhpsszktkveeq), ACTIVE_HEALTHY, PostgreSQL 17.12.

В public.global_library_entries:
- 35 активных disadvantage rows;
- 0 архивных;
- 10 summary ровно по 145 символов: Bad Smell, Oblivious, One Arm, One Eye, Paranoia, Stubbornness, Jealousy, Gluttony, Stuttering, No Sense of Smell/Taste.
- Девять из этих десяти (все, кроме Bad Smell) совпадают с текущими оборванными seed summaries. Bad Smell: DB 145 chars, seed 147 chars.
- CHECK constraint разрешает summary до 2000 символов. Ограничения на 145/150 нет.

Итак, обрыв уже сохранён в БД. Это не только дефект локального seed preview.

## 2. Миграции

Live migration history заканчивается на 0058_historical_library_mechanics_immutable. 0059 и 0060 не применены. В live DB отсутствуют четыре записи seed: Berserk, Bully, Charitable, Chronic Depression. Файлы миграций в GitHub не равны факту применения миграций в live Supabase.

## 3. API/UI

- library-api.mjs list() возвращает RPC rows без обрезки; save() trim-ит и проверяет максимум 2000 символов.
- list_global_library_entries возвращает e.* без substring/left.
- library-view.mjs выводит entry.summary напрямую.

Текущая цепочка API/UI не обрезает summary. Вероятное место возникновения — до записи в БД (authoring/исторический импорт/ручная загрузка); конкретный источник пока unverified.

## 4. Seed ↔ live DB

- Seed: 39 entries.
- Live DB: 35 соответствующих identities, 4 отсутствуют.
- 35 identities найдены, но ни одна запись не совпадает полностью по всем signature fields. Различия включают description, rules_data, tags, license_note и summary.
- Массовый upsert небезопасен. Нужен построчный diff и проверка references/usage до любого обновления.
- Выполнено read-only сопоставление по основным полям. Node import planner локально не запускался.

## 5. Документы и ограничения

- Inventory block 27: commit 10e9b2b0b240b664bc84c68ce935f3bb9b1b1afb; blob SHA e8eeb19d7ff7037e02b1fe6804b66388ecc22124.
- Diary entry №71 добавлена отдельным коммитом.
- Latest report обновлён отдельным коммитом.

Не менялись БД, миграции, код, тесты и JSON seed. Не запускались planner, Node tests, CI. 0059/0060 не применялись.

## 6. Следующий шаг

Построить полный diff 35 записей с классификацией расхождений, проверить references/usage и подготовить безопасный reconciliation proposal. Никаких массовых UPDATE до отдельного согласования.
