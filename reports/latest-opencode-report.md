# Итоговый отчёт — GE-027.11: обновление CI workflow

**Дата:** 2027-01-01  
**Ветка:** `ge-027-11-global-library`  
**Задача:** устранить предупреждения GitHub Actions о Node.js 20 в старых major-версиях Actions и повторно проверить CI.  
**Статус:** workflow обновлён; CI push run #960 успешно завершён.

## Выполнено

В `.github/workflows/javascript-checks.yml`:
- `actions/checkout@v4` заменён на `actions/checkout@v5`;
- `actions/setup-node@v4` заменён на `actions/setup-node@v5`;
- версия Node.js проекта оставлена `22`.

Причина: CI run #959 показывал два предупреждения о Node.js 20 в целевых runtime старых версий Actions и принудительном запуске на Node.js 24. Обновлены только служебные Actions; runtime приложения не менялся.

## Изменённые файлы

1. `.github/workflows/javascript-checks.yml` — обновлены major-версии Actions.
2. `docs/architecture/GE-027.11-global-library.md` — добавлена запись о причине, изменении и CI.
3. `docs/DEVELOPMENT-DIARY.md` — добавлен результат проверки.
4. `reports/latest-opencode-report.md` — этот отчёт.

## Проверки

### Локальные проверки до workflow-only изменения

- Команда: `node --test app/tests/*.test.mjs`.
- Результат: 247 passed, 0 failed, 0 skipped.
- Команда: `node --check app/src/main.mjs`.
- Результат: успешно, синтаксических ошибок нет.
- Команда: `git status`.
- Результат на синхронизированном предыдущем commit: `working tree clean`, ветка была up to date с origin.

Локальные тесты после workflow-only commit отдельно не запускались. Полная JavaScript проверка выполнена в CI.

### GitHub Actions

- Предыдущий run #959: JavaScript SUCCESS, Database SUCCESS; в Annotations были два предупреждения об Actions на Node.js 20.
- Новый push run #960, ID `53136549653`, commit workflow `704800005bdedfc05db70ae62444e5ad26c11dcb`.
- JavaScript job: SUCCESS. Checkout, Set up Node.js, syntax check и unit tests завершились успешно.
- Database job: SUCCESS. Успешно завершились запуск PostgreSQL 17, Checkout, установка PostgreSQL client, Supabase compatibility bootstrap, применение миграций по порядку, grant shim, concurrency regression suite и SQL regression suite.
- Run завершён успешно; оба job имеют conclusion `success`.

Production Supabase не использовалась и не изменялась. Database CI выполнялся на временном PostgreSQL service container.

## Коммиты

- Workflow: `704800005bdedfc05db70ae62444e5ad26c11dcb`.
- Architecture note: `80127e67b6302945acf2ee027abf4df2739bb64b`.
- Development diary: `ff7546841231ea19c7e71f6f6fe46960a684b1ed`.
- Отчёт публикуется отдельным обычным commit; его SHA будет доступен после завершения этой операции.

## Ссылки

- [Workflow file](https://github.com/rrrafchik/gurps-easy/blob/ge-027-11-global-library/.github/workflows/javascript-checks.yml)
- [Workflow commit](https://github.com/rrrafchik/gurps-easy/commit/704800005bdedfc05db70ae62444e5ad26c11dcb)
- [Architecture document](https://github.com/rrrafchik/gurps-easy/blob/ge-027-11-global-library/docs/architecture/GE-027.11-global-library.md)
- [Development diary](https://github.com/rrrafchik/gurps-easy/blob/ge-027-11-global-library/docs/DEVELOPMENT-DIARY.md)
- [CI run #960](https://github.com/rrrafchik/gurps-easy/actions/runs/53136549653)

## Ограничения и оставшаяся работа

- Успешный CI подтверждает автоматические проверки, но не заменяет браузерную приёмку UI.
- Жизненный цикл перков остаётся открытым продуктовым вопросом: снятие/возврат CP, полномочия и журналирование нельзя менять без согласования.
- Не подтверждена ручная приёмка всех сценариев GE-027.11.
- Независимый аудит не проводился; статус `audited` не присваивается.
- Отсутствие всех annotations нового run не проверялось отдельным запросом; подтверждены успешные jobs и steps.
- SHA-256 не рассчитывался: для этой workflow-only задачи контрольные суммы не требовались.

## Следующий шаг

Продолжить функциональный аудит GE-027.11: проверить текущее состояние браузерной приёмки библиотеки и сформировать конкретный сценарий ручного тестирования. Отдельно получить решение пользователя по lifecycle перков до изменения правил их снятия или возврата CP.
