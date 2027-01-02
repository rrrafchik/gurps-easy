# Отчёт — GE-027.11: parity migration 0060 и JSON seed

## Результат

Ручное сопоставление migration 0060 и JSON seed подтвердило совпадение четырёх записей по всем общим полям:

| Original | Page | CP | Status |
|---|---:|---:|---|
| Berserk | B124 | −10 | match |
| Bully | B125 | −10 | match |
| Charitable | B125 | −15 | match |
| Chronic Depression | B126 | −15 | match |

Совпадают русское/английское имена, тип, summary, description, модель и стоимость CP, max_level, rules_data, tags, source, source_page, translation_credit и license_note. SQL отдельно задаёт is_homebrew=false; JSON seed не содержит соответствующего поля.

## Ограничение migration 0060

Guard миграции проверяет только наличие четырёх уникальных canonical identities. Если все четыре уже есть, миграция пропускает INSERT без проверки содержимого. Следовательно, она не устраняет drift уже существующих строк. Существующий тест проверяет JSON entries и выбранные поля, но не сравнивает JSON с SQL migration.

## Внутренняя структура seed

- 39 записей, все disadvantage.
- fixed: 34; variable: 4; per_level: 1.
- source_page диапазон B124–B163, 20 разных значений.
- Code of Honor: 3 варианта; Cold-Blooded: 2; Dread: формула дистанции 1–11 ярдов; Chummy/Gregarious: два уровня.
- Metadata source_basis.pages указывает B126–B127 и не описывает все фактические страницы entries. Значение оставлено без изменения, так как назначение поля неоднозначно. Seed помечен curated_seed и не заявляет полноту каталога.

## Изменения

- Inventory block 24: commit 49b0b464ef9b5fc27a39b6ddbaacc02bbdd60fe5, blob SHA 2b5612b8bd7c329559267bb3986f82ff05e741c8.
- Diary entry №68: commit ddb70e9474985351884f150dfa9e8df9e5ee54bc, blob SHA df5d2441d6c909e565a9a7da66470371ffdb1836.
- Latest report обновлён отдельным коммитом.

## Не выполнено

Не запускались Node tests, CI, import dry-run с экспортом live DB и запросы к Supabase. GMentor identity и live DB parity остаются unverified. Код, JSON seed, миграции и база не менялись.

## Следующий шаг

Проверить оставшиеся seed entries против Basic Set, подготовить тест-кейсы migration/seed parity и получить безопасный read-only export global_library_entries для import planner.
