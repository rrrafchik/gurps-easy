# Отчёт — GE-027.11: исправление SQL пакетов библиотеки Basic Set

## Состояние

Пакеты 0061–0070 продолжают наполнять общую библиотеку недостатками и причудами Basic Set. В этом цикле исправлены ошибки, найденные при сверке с фактической схемой и CI:

1. Migration 0070 заменена импортом 31 записи из curated quirk seed. Причуды используют `cost_mode='none'`, `base_cost=NULL`, `rules_data.cp_value=-1`.
2. Migration 0069 очищена от Gigantism, Distinctive Features, Cannot Float и Horrible Hangovers: эти записи нельзя импортировать как обычные недостатки.
3. После удаления последнего tuple из 0069 удалена оставшаяся завершающая запятая, из-за которой SQL был синтаксически некорректен.

## Проверки

- Статически проверены все миграции 0061–0070: 201 tuple после очистки 0069.
- Все fixed/per_level disadvantage rows имеют отрицательную стоимость.
- Все 31 quirk имеют правильную модель стоимости.
- 11 повторов canonical English identity между пакетами защищены idempotent NOT EXISTS по типу и оригинальному имени.
- PR CI: JavaScript passed, Database failed на шаге Apply migrations in order. Конкретная синтаксическая ошибка в migration 0069 найдена и исправлена; новый CI после исправления пока не появился, поэтому успешное применение не подтверждено.

## Коммиты

Feature branch `ge-027-11-global-library`:
- 0070 quirk model correction: `b7dfd7f76f675f18498a2b0581f2cddf7a741da2`, blob `338d1e2d398dfd20238760987e5ae919a624d726`;
- 0069 category cleanup: `d1624618bd57da27df7912334b29f73f676c14d6`, blob `aa5dcc968a5b81612abbaefeb944eb22ea866895`;
- 0069 trailing comma fix: `b402a745acbbd40cd5d5d349a2957513c66f02cf`, blob `71fd94e4593b0d8ea193632fcec346e608e32878`.

Diary entries №81–82 внесены в `docs/DEVELOPMENT-DIARY.md`.

## Ограничения

Live Supabase не менялась. CI должен пройти после последнего коммита до того, как считать миграции пригодными к применению.
