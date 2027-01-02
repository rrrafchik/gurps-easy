# Отчёт — GE-027.11: migration 0060 hardening

## Изменения

Migration `0060_add_four_basic_mental_disadvantages.sql` усилена:
- guard учитывает archived и Homebrew identities;
- допускает вставку только при отсутствии всех четырёх canonical identities;
- повторный запуск пропускается только после проверки source/page/cost/max_level и ключевых rules_data;
- partial/duplicate/archived/Homebrew/conflicting states приводят к явной ошибке.

Добавлен `supabase/tests/21_basic_disadvantage_seed_integrity.sql` с проверками четырёх canonical rows, отсутствия archived duplicates, source/page/cost и основных typed mechanics.

## Ограничения

- Migration 0059 не менялась и остаётся HOLD.
- Live Supabase не изменялась.
- Seed не менялся.
- SQL test добавлен, но пока не запускался. CI PASS не заявляется.

## Commits

- Migration 0060: c2b267c01bf32310741d7358c35ecede045aee74.
- SQL test: a039b22e651adc69bcdb9a6a6f733c560f9a6293.
- Inventory block 32: ed4c42bee30961009d5babf8bc739a65cead9cc3, blob 20a42c68ef6804688883c8e99b0034363fc42847.
- Diary entry №76 и этот report — отдельные commits.

Следующий шаг: проверить PR CI и устранить ошибки до дальнейшего deployment review.
