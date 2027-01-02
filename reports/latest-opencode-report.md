# Отчёт — GE-027.11: consumer audit disadvantage rules_data

## Что проверено

`library-view.mjs`, `character-editor.mjs`, `character-data.mjs`, `library-api.mjs` и библиотечные тесты.

## Результат

- Общая библиотека выводит rules_data как общий текстовый список. Специализированной интерпретации disadvantage keys нет.
- Character editor для недостатков показывает описание и стоимость. При добавлении/выкупе используются identity, base_cost и level; rules_data не переносится в character JSON и не участвует в CP calculation.
- rules_data используется для difficulty/attribute только в отдельном flow глобальных skills.
- Валидация character data не проверяет disadvantage rules_data.
- Variant IDs Code of Honor и поля Colorblindness/Cold-Blooded не имеют специализированного consumer.

## Значение для reconciliation

Все rules_data diffs сейчас контентные/отображаемые, а не действующие автоматические эффекты. Изменение не должно менять CP или вычисляемое состояние персонажа в текущей реализации. Но неправильные значения всё равно вводят игроков/Мастера в заблуждение. Для будущей автоматизации нужна типизированная domain schema и отдельные тесты.

## Документы

- Inventory block 30: commit 86a7b908e051e9233f32f0ee045173f5cc0e4a32, blob SHA 19616531bf2777feb6f7fe88bc6fea679c8daaf5.
- Diary entry №74 добавлена отдельным коммитом.
- Latest report обновлён отдельным коммитом.

DB, seed, product code и tests не изменялись. Audit read-only.
