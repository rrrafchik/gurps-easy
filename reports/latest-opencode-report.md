# Отчёт — GE-027.11: заполнение общей библиотеки Basic Set

## Последний завершённый пакет недостатков

Migration 0071 добавила три отрицательных уровня Wealth из Basic Set B25: Dead Broke (−25 CP), Poor (−15 CP), Struggling (−10 CP). Database CI для 0071 прошёл успешно.

## Текущий пакет преимуществ

Migration 0072 добавляет первые 20 записей из curated advantages seed (всего 120 записей): 360° Vision, Absolute Direction, Absolute Timing, Acute Senses, Affliction, Allies, Amphibious, Animal Empathy, Brachiator, Channeling, Clairsentience, Danger Sense, Daredevil, Dark Vision, Rapid Healing, Rapier Wit, Alternate Identity, Ambidexterity, Binding, Breath-Holding.

Все поля перенесены из seed; NULL для integer-колонок типизирован явно. Импорт идемпотентен по entry_type и name_original.

Commit: `c94e428e3961cab6584a10e505ade4682ae42802`; blob: `85addb6c59cdf7ea506e6d6b18d995b1fc13593c`. CI push запущен, окончательный результат ещё не подтверждён.

## Состояние

- Disadvantages seed: 39 записей, все canonical names сопоставлены с миграциями 0061–0068.
- Дополнительные записи недостатков из указателя: migration 0069.
- Quirks: 31 запись из curated seed в migration 0070.
- Negative Wealth: 3 записи в migration 0071.
- Advantages seed: 120 записей; пакет 0072 содержит первые 20, остальные будут добавляться последовательными пакетами.

PR #11 остаётся Draft, base `ge-027-10-trait-prerequisites`. Live Supabase не менялась.
