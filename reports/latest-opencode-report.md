# Отчёт — GE-027.11: reconciliation disposition и review migrations 0059/0060

## Аудит закрыт как подготовительный этап

Для 22 conflicts зафиксированы рабочие dispositions. Это рекомендации к patch, не разрешение на live deployment.

### Preserve DB / merge

- Preserve DB: Motion Sickness, Slow Eater, Megalomania — DB содержит более полные механические сведения, seed их опускает.
- Clueless/Callous — сохранить подтверждённые эффекты, убрать дублирование/потерю metadata при последующей нормализации.
- Merge seed after normalization: Colorblindness (шесть −1 skill modifiers); Cold-Blooded (пороги 50°F/65°F); source_status-only differences у Fearfulness, Dread, Squeamish, Hidebound, Bloodlust, Xenophilia, Unluckiness.
- Editorial text review: Killjoy, Laziness, Slow Riser, Space Sickness.
- Unresolved: Code of Honor, Bad Smell, Lunacy.

### Migration 0059 — HOLD

Миграция обновляет шесть записей. Code of Honor упрощён до трёх фиксированных вариантов, хотя Basic Set описывает несколько конкретных кодексов и общую ценовую формулу. Lunacy включает фазовые эффекты, не подтверждённые доступным extracted source text. Bad Smell содержит unresolved perfume interpretation. Общий guard требует все шесть записей и abort-ит всю миграцию при неполном наборе. Usage guard не доказывает отсутствие всех исторических references.

Переделать на независимые guards/updates; три unresolved записи исключить до source verification. Не применять к live.

### Migration 0060 — conditional after hardening

Вставляет Berserk, Bully, Charitable, Chronic Depression. Текущая guard:
- не фильтрует archived_at/is_homebrew;
- пропускает любой набор из четырёх identity без проверки содержимого;
- не выдаёт per-identity preflight;
- не гарантирует совпадение с seed.

Перед deployment harden guard, сверить каждую строку с seed и добавить тесты partial/archived/duplicate/conflicting identities.

## Следующий этап

Подготовить patch migrations 0059/0060 и reconciliation tests. Сначала локальные проверки и review diff; live Supabase не менять до отдельного согласования.

## Документы

- Inventory block 31: commit 012a67fe8c470cd750e5800749b035904198434a, blob SHA f7ada0b931da1a8f6ba59266ef1113d3debe0597.
- Diary entry №75 добавлена отдельным коммитом.
- Latest report обновлён отдельным коммитом.

DB, seed, migrations, product code и tests не изменялись в этом блоке.
