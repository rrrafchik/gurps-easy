# Отчёт — GE-027.11: field-level audit rules_data conflicts

## Статус

Разобраны все 17 записей, у которых signature planner обнаруживает rules_data diff. Выделены содержательные различия и служебные поля.

## Содержательные группы

| Запись | Вывод |
|---|---|
| Clueless, B126 | Basic Set подтверждает +4 сопротивление Sex Appeal, −4 Etiquette, −2 reaction. Seed дублирует reaction; DB хранит отдельным полем. Нужен consumer mapping. |
| Code of Honor, B127–128 | Variant IDs seed отсутствуют в DB; формулировки последнего профиля отличаются. Требуется точная сверка вариантов и английского оригинала. |
| Cold-Blooded, B126–127 | Basic Set подтверждает температурные пороги 50°F и 65°F. Seed содержит пороги, DB только Mild/Severe + review flag. |
| Colorblindness, B127 | Шесть skill modifiers −1 есть в seed и отсутствуют в DB rules_data. |
| Lunacy, B143 | DB хранит только подтверждённый full-moon trigger и extraction warning. Расширенные фазы/Will/SC/Laziness из seed не принимать без повторного чтения источника. |
| Megalomania, B144 | DB содержит reaction modifiers, которых нет в seed; источник подтверждает grand goal/any cost. |
| Motion Sickness, B143 | DB содержит HT checks, success/failure penalties, daily long-trip check, inability to learn vehicle operation; seed опускает механику. |
| Slow Eater, B154 | DB содержит 2-hour meals, 30-minute baseline, 4.5-hour daily loss; seed опускает механику. |
| Bad Smell, B126 | Различие concealable_with_perfume требует проверки исходного текста. |

## Не механические differences

Fearfulness, Dread, Squeamish, Hidebound, Bloodlust, Xenophilia, Unluckiness: diff только из-за source_status. Callous: note/metadata difference, механические эффекты совпадают.

## Решение

Не применять seed целиком. DB богаче для Motion Sickness, Slow Eater и Megalomania; seed богаче для Colorblindness и Cold-Blooded. Lunacy, Bad Smell, Code of Honor остаются unresolved. Clueless требует выяснить mapping reaction между rules_data и отдельным полем.

## Документы

- Inventory block 29: commit 767423099bc0a716e99b9a78403ee8def83f9620, blob SHA ccf8aa53bcb7b333e1dfaad26857801ee9fac98e.
- Diary entry №73 добавлена отдельным коммитом.
- Latest report обновлён отдельным коммитом.

Источник: русский GURPS Basic Set: Characters, B126–B128, B143–B144, B154. Lunacy text extraction неполон; соответствующие детали помечены unverified. Live DB и seed не изменялись.
