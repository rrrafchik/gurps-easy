# GE-016.1 — фундамент модуля персонажей

**Статус:** код, миграция, API и unit tests опубликованы в development. GitHub Actions прошёл успешно: syntax check PASS, 41/41 unit tests PASS на коммите тестового среза. Миграция 0010 не применялась к локальному Supabase; RLS/JWT runtime tests и UI не выполнены. GE-016.1 остаётся частично завершённым до проверки БД.

## Исходное состояние

- Репозиторий: rrrafchik/gurps-easy
- Рабочая ветка: development
- Исходный HEAD: e9049451b957ea047002e715b9a21678cc7d8392
- Итоговый HEAD на момент отчёта: 258041b4e0dbb0b47a84c9ed81b2602f0d02846b
- main не изменялась.

## Что сделано

1. Добавлена append-only миграция supabase/migrations/0010_characters.sql.
2. Добавлена таблица public.characters: campaign_id, owner_id, name, concept, data JSONB, version и временные поля.
3. Добавлены индексы активных персонажей по кампании и владельцу.
4. Добавлен триггер версии: каждое обновление увеличивает version и обновляет updated_at.
5. Добавлены разрешения character.create (owner/GM/player) и character.manage (owner/GM).
6. Добавлены RLS политики чтения, создания и обновления. Клиенту выданы узкие column-level grants; поля владельца, кампании, версии, времени и архивирования не редактируются напрямую.
7. Добавлен app/src/api/character-api.mjs с list/get/create/update, валидацией и optimistic concurrency по ожидаемой версии.
8. Добавлены 5 тестов app/tests/character-api.test.mjs.
9. Добавлена архитектурная спецификация docs/architecture/GE-016-character-module.md.
10. Обновлены docs/project-status.md и этот актуальный отчёт.

## Изменённые файлы

- supabase/migrations/0010_characters.sql (new)
- app/src/api/character-api.mjs (new)
- app/tests/character-api.test.mjs (new)
- docs/architecture/GE-016-character-module.md (new)
- docs/project-status.md
- reports/latest-opencode-report.md

## Проверки

| Проверка | Результат |
|---|---|
| GitHub Actions run 49006532821 | SUCCESS |
| JavaScript syntax check | PASS, все app/src и app/tests *.mjs |
| Unit tests | PASS, 41/41 |
| Локальный запуск Node тестов в среде разработки | NOT RUN; контейнер не имеет доступа к GitHub clone и пользовательская машина не доступна из этой сессии |
| Применение миграции 0010 на Supabase | NOT RUN |
| RLS/JWT матрица owner/GM/player | NOT RUN |
| Проверка конкурентного PATCH на PostgreSQL | NOT RUN; API unit test покрывает конфликтный ответ, но не реальную гонку БД |
| Browser/mobile tests | NOT RUN; UI пока не реализован |

Успешный Actions run: https://github.com/rrrafchik/gurps-easy/actions/runs/49006532821
Проверен job test: syntax и unit-test steps completed/success.

## Источники GURPS 4e

В GE-016.1 формулы правил не реализованы. Для следующего этапа сверены исходные ориентиры Basic Set: Characters, pp. 14–15 (базовые характеристики и стоимость уровней), pp. 15–17 (вторичные характеристики и связанные показатели), p. 13 (лист персонажа как перечень полей). См. доступный preview/скан: https://dtrpg-public-files.s3.us-east-2.amazonaws.com/custom_previews/12199/224830.pdf. Перед production rules engine нужна повторная сверка по печатному/официальному экземпляру и тесты каждого расчёта.

## Ограничения и риски

- JSONB сейчас проверяется как объект; полной server-side JSON schema validation ещё нет.
- UI редактора и вкладки не добавлены.
- RLS-политики и grants ещё не прошли применение и runtime-тест на локальном Supabase.
- API optimistic concurrency предполагает, что PostgREST возвращает представление изменённой строки; это покрыто mock-тестом, но не runtime.
- Нельзя считать модуль персонажей завершённым или безопасно проверенным до GE-016.3.

## Следующие задачи

- GE-016.2: вкладочный интерфейс персонажа: Общее, Характеристики, Навыки, Преимущества, Недостатки, Боевые параметры, Снаряжение, Заметки; список/создание/редактирование, dirty state и конфликт версии.
- GE-016.3: JSON schema validation, SQL/JWT RLS regression tests, применение миграции на локальном Supabase.
- GE-017: чистый GURPS 4e rules engine с источником/страницей/статусом и граничными тестами.

## SHA и публикация

- Коммиты GE-016.1 опубликованы в development; push выполнен через GitHub Contents API.
- Итоговый HEAD на момент отчёта: 258041b4e0dbb0b47a84c9ed81b2602f0d02846b
- SHA-256 исходных файлов в этом отчёте не вычислялись.
- Никакие файлы в legacy/ и миграции 0001–0009 не изменялись.