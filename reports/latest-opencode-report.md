# Отчёт — GE-027.11: reconciliation audit seed ↔ live DB

## Итог по import planner signature

Read-only export live DB (35 active disadvantage rows) сопоставлен с 39 seed entries по identity и нормализации, воспроизводящей scripts/plan-library-import.mjs:

| Action | Count |
|---|---:|
| unchanged | 13 |
| conflict | 22 |
| insert | 4 |
| update | 0 |

**Исправление предыдущего вывода:** блок 27 утверждал, что совпадений нет. Это было неверно из-за прямого сравнения без planner normalization. После canonical JSON, сортировки tags и нормализации nullable text — 13 записей unchanged.

## 22 conflicts

`rules_data` diff есть у 17 записей: Clueless, Code of Honor, Cold-Blooded, Colorblindness, Fearfulness, Dread, Squeamish, Hidebound, Bloodlust, Xenophilia, Unluckiness, Callous, Lunacy, Megalomania, Motion Sickness, Slow Eater, Bad Smell.

Остальные conflicts связаны с summary/description/tags/license_note. License_note drift нельзя считать косметическим без проверки атрибуции. Unchanged не означает verified against Basic Set: несколько совпадающих summary остаются оборванными.

## Missing entries

Berserk, Bully, Charitable, Chronic Depression отсутствуют в live DB. Миграция 0060 не применена.

## Usage references

FK references на global_library_entries: character_global_trait_operations.library_entry_id и character_global_perk_operations.library_entry_id. Обе таблицы пусты. Поиск ID entries в characters.data::text не нашёл совпадений. Это не исключает логические ссылки по имени, snapshots и клиентское состояние; до update требуется дополнительный аудит.

## Рекомендация

Массовый upsert запрещён до ручного разбора. Следующий блок — field-level audit 17 rules_data conflicts и отдельная проверка license_note drift.

## Документы

- Inventory block 28: commit 8acd6acd7a28092ea5d447cee267770af0ad8df9, blob SHA f059eaa7701abdad613ac31f4328347125d08b72.
- Diary entry №72 добавлена отдельным коммитом.
- Latest report обновлён отдельным коммитом.

Все запросы к Supabase были read-only. DB, seed, migrations, tests и product code не менялись.
