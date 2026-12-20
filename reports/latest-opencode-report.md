# GE-017.3 — продолжение проверки CI и локального smoke test

## Идентификация

- **ID задачи:** GE-017.3 follow-up
- **Название:** проверка опубликованного GE-017.3 и готовности локального smoke test
- **Цель:** сверить актуальное состояние `development`, проверить CI и локальные тесты; честно зафиксировать состояние браузерной проверки.
- **Репозиторий:** `rrrafchik/gurps-easy`
- **Ветка:** `development`
- **Исходный commit SHA:** `d7f3fc57b23566254cd560195b73e43f2802cb29` (последний коммит, поступивший перед этой задачей)
- **Рабочий commit SHA:** `4bc59eaf4dd7187a142bd0dc2e7d589bd7321ade`
- **Публикация:** commit `4bc59ea` подготовлен обычным коммитом в `development`; push выполняется после финальной сверки remote HEAD.

## Исходное состояние и решения

Локальная ветка была чистой, но отставала от `origin/development` на два документационных коммита. Она обновлена fast-forward до `d7f3fc5`. Продолжается GE-017.3: браузерный smoke test персонажа, предметов и переносимой массы оставался незавершённым. Решение о поле carried уже реализовано явным чекбоксом; отсутствие поля в старых данных трактуется как переносимый предмет.

Изменение правил GURPS, схемы БД, API и продуктовых решений не требовалось. Не добавлялись зависимости.

## Выполнено

- Проверены `AGENTS.md`, `docs/DEVELOPMENT-DIARY.md` (включая раздел 20), `docs/project-status.md`, `docs/architecture/GE-017-rules-engine.md`, `reports/README.md` и предыдущий актуальный отчёт.
- Проверено состояние Git и fast-forward выполнен с `a934cdad4a99a4dbad750267220751601d65c6d2` на `d7f3fc57b23566254cd560195b73e43f2802cb29`.
- Получен GitHub Actions run 50634972320 для `d7f3fc5`: `javascript` — success; `database` — success, включая применение миграций и SQL regression suite.
- Локально запущен полный набор JS-тестов: 92/92 прошли.
- Запущена проверка синтаксиса каждого `.mjs` в `app/src` и `app/tests`: ошибок нет.
- Уточнены матрица состояния, GE-017 и дневник: CI подтверждён; решение по carried закрыто; браузерная проверка честно отмечена как заблокированная.

## Изменённые файлы

- `docs/architecture/GE-017-rules-engine.md` — обновлены статусы GE-017.3.
- `docs/project-status.md` — синхронизированы состояние rules engine и результат CI.
- `docs/DEVELOPMENT-DIARY.md` — добавлена запись о проверке и следующем шаге.
- `reports/latest-opencode-report.md` — этот полный отчёт.

## Проверки и точные команды

| Команда / источник | Результат |
|---|---|
| `git fetch origin development` | Получены два новых коммита; удалённая ветка указывала на `d7f3fc5`. |
| `git merge --ff-only origin/development` | PASS; безопасный fast-forward с чистого дерева. |
| GitHub Actions run `50634972320` | PASS; `javascript` и `database` jobs завершены успешно. [Run](https://github.com/rrrafchik/gurps-easy/actions/runs/50634972320) |
| `node --test app/tests/*.test.mjs` | PASS: 92 tests, 92 pass, 0 fail. Node показал предупреждение ExperimentalWarning о localStorage; тесты успешны. |
| `Get-ChildItem app/src -Filter *.mjs -Recurse \| ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }; Get-ChildItem app/tests -Filter *.mjs -Recurse \| ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }` | PASS; проверены синтаксис всех модулей источников и тестов, ошибок нет. |
| `npx supabase status` | НЕ ПРОЙДЕНА: `StatusDbInspectError`, Docker API `dockerDesktopLinuxEngine` отсутствует. CLI не смог проверить контейнеры. |
| Браузерный smoke test с локальным Supabase | НЕ ВЫПОЛНЕН: Supabase не запущен из-за отсутствующего Docker engine. Никакой браузерный PASS не заявляется. |

После публикации GitHub Actions run 50636102855 для commit `88627176c704267ff5a9fd1171cfa8fc8a45082e` завершился успешно: jobs `javascript` и `database` — success.

## Ограничения и следующий шаг

GE-017.3 остаётся незавершённой до браузерного smoke test. После доступности Docker Desktop/Linux engine запустить локальный Supabase и проверить создание и сохранение персонажа, массу двух переносимых предметов, исключение хранимого предмета, неизвестную массу переносимого предмета и повторное открытие данных. Источники и степень проверки формул Basic Set pp. 14–17 не менялись; publisher-hosted full-text cross-check всё ещё не подтверждён.

## Ссылки

- [Исходный commit `d7f3fc5`](https://github.com/rrrafchik/gurps-easy/commit/d7f3fc57b23566254cd560195b73e43f2802cb29)
- [Commit задачи `4bc59ea`](https://github.com/rrrafchik/gurps-easy/commit/4bc59eaf4dd7187a142bd0dc2e7d589bd7321ade)
- [Опубликованный commit с завершившимся CI `8862717`](https://github.com/rrrafchik/gurps-easy/commit/88627176c704267ff5a9fd1171cfa8fc8a45082e)
- [GitHub Actions run 50636102855](https://github.com/rrrafchik/gurps-easy/actions/runs/50636102855)
- Изменённые файлы: [GE-017](https://github.com/rrrafchik/gurps-easy/blob/development/docs/architecture/GE-017-rules-engine.md), [матрица проекта](https://github.com/rrrafchik/gurps-easy/blob/development/docs/project-status.md), [дневник](https://github.com/rrrafchik/gurps-easy/blob/development/docs/DEVELOPMENT-DIARY.md), [отчёт](https://github.com/rrrafchik/gurps-easy/blob/development/reports/latest-opencode-report.md).
