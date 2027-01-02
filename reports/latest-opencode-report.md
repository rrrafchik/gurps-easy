# Отчёт — GE-027.11: начальная матрица source identity и доступ к seed

## 1. Результат

Начато построение соответствия Basic Set source identity → GMentor library identity → application seed identity. В инвентаризацию добавлены правила идентификации и первичные контрольные случаи. Нельзя объединять записи только по названию: необходимы страница, тип, цена, вариант и родительская связь.

## 2. Контрольные случаи

- Cannot Speak B125 −15 и Mute B125 −25: GMentor отображает подозрительную перестановку цены/описания; зафиксировано mismatch.
- Cannot Learn B125 −30 (disadvantage) отделяется от Cannot Learn B165 −1 (Quirk).
- Chummy/Gregarious — варианты одной черты.
- Cold-Blooded B127 −5/−10: исходная детализация профилей пока partial.
- Combat Paralysis B127 −15 и Chronic Pain B126 (variable) — отдельные источниковые записи.
- Pacifism B148 — пять взаимоисключающих профилей.
- Phantom Voices B148 — три профиля.
- Restricted Vision B151 — два профиля.
- No Manipulators и Reputation отмечены как ссылки, не отдельные недостатки для импорта.

## 3. Seed schema — блокер

Описание GE-027 в docs/architecture/GE-027-character-advancement.md подтверждает, что migration 0028 реализует CP ledger, advancement requests и RPC. Но предполагаемый путь supabase/migrations/0028_character_advancement.sql не найден; предполагаемый supabase/seed.sql также не найден. GitHub file search по общим запросам seed/trait не вернул результатов. Фактические таблицы, PK/FK, ограничения, seed IDs и текущий состав записей не подтверждены. Ранее упоминавшееся число 39 не является подтверждённым текущим срезом.

Это ограничение обнаружения файлов, а не вывод, что seed отсутствует. Необходимо получить точные пути или список файлов ветки. До этого нельзя писать достоверную матрицу seed identity и тест-план импорта.

## 4. Документы и коммиты

Feature branch ge-027-11-global-library:
- Crosswalk baseline commit: edb1c2623c50302c7fb7d74716aceed17aa2a100.
- Inventory blob SHA: 96bf09d084c6587df59ccf71475b399c6fd9dae9.

Development:
- Diary entry №66 добавлена отдельным коммитом.
- Этот отчёт обновлён отдельным коммитом.

## 5. Границы проверки

Seed, продуктовый код, тесты, миграции, SQL и live Supabase не менялись. CI документационных коммитов не запускался. Локальная копия пользователя не синхронизировалась.

## 6. Следующий шаг

Получить достоверный список файлов ветки development или точные пути migration 0028 и seed. Прочитать фактические DDL и INSERT/seed, заполнить seed identity и проверить parent/variant, типы, локализацию, источники и ограничения. Только затем составлять тест-план импорта.
