# Отчёт — GE-027.11: матрица 39 seed identities и исправление branch lookup

## 1. Исправление предыдущего статуса

Seed искался по development, но GE-027.11 ведётся в feature branch ge-027-11-global-library. Полный tree feature branch подтвердил JSON seed, валидатор и import planner. Предыдущий вывод о недоступности seed был ошибкой выбора ветки и исправлен.

## 2. Seed inventory

Файл: data/reference/gurps4e-disadvantages-basic-set-seed.json.
- 39 записей, все entry_type=disadvantage.
- fixed: 34; variable: 4; per_level: 1.
- У всех заполнены русское/английское имя, источник, страница и переводческий credit.
- Это curated seed, а не полный Basic Set catalogue.
- Metadata source_basis.pages указывает 126–127, но source_page записей лежат в диапазоне B124–B163. Это несогласованность metadata, пока не исправлялась.
- Каноническая seed identity: entry_type + name_original. UUID в global_library_entries — другая identity.
- В inventory добавлена таблица всех 39 записей с именем, страницей, ценой/моделью, seed presence и GMentor unverified status.

## 3. Схема и миграции

- 0042 создаёт public.global_library_entries; прямой уникальный constraint по entry_type + name_original не задан.
- 0046 разрешает отрицательные CP для disadvantage.
- 0055 разрешает NULL max_level для неограниченных по источнику уровней; допустимые cost_mode — per_level/variable.
- 0059 обновляет шесть существующих записей и отказывается от частичного набора или изменения уже используемых записей.
- 0060 добавляет четыре записи Berserk, Bully, Charitable, Chronic Depression. Все четыре также есть в JSON seed; нужен content parity audit.
- 0059/0060 не импортируют весь JSON seed.

## 4. Инструменты и тесты

- validate-library-seed.mjs — только структурная проверка, без подключения к Supabase.
- plan-library-import.mjs — dry-run comparison по entry_type + name_original; insert/unchanged/update/conflict; --apply запрещён.
- library-seed.test.mjs проверяет все три JSON seed-файла и отдельные source batches.
- library-import-plan.test.mjs проверяет повторный импорт, конфликты, дубли и каноническую identity.
- Тесты в этом цикле не запускались.

## 5. Изменения и доказательства

Feature branch ge-027-11-global-library:
- Inventory matrix commit: a44d61be22fb70c1a37f87b776bb7a376897bf45.
- Inventory blob SHA: 1ce49573a35ada34849c54544c80eab5bb9a6606.

Development:
- Diary entry №67 добавлена отдельным коммитом.
- Этот отчёт обновлён отдельным коммитом.

## 6. Что не проверено / не менялось

Не подтверждены live DB UUID и текущий набор строк global_library_entries; не получен экспорт для --existing; GMentor identity не сопоставлена адресно. Не запускались Node tests, локальный dry-run, CI или live Supabase queries. Не менялись код, JSON seed, миграции и база. PR #11 остаётся open/draft; base branch не менялся.

## 7. Следующий шаг

Проверить parity четырёх записей migration 0060 с JSON seed; затем выполнить внутреннюю валидацию всех 39 записей и собрать реальный import plan по экспорту global_library_entries. GMentor проверять отдельной колонкой и не делать выводов об отсутствии карточек по неполному scrape.
