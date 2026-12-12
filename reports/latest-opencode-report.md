# GE-015.1 — архитектурная сверка и спецификация фронтенда

**Статус:** документационная часть опубликована; локальная проверка рабочей копии ожидает пользователя. Не является независимым аудитом.

## Исходное состояние

- Репозиторий: `rrrafchik/gurps-easy`
- Ветка: `development`
- Исходный HEAD: `429b1491ae9dee049a35f0814371a04079b5ea7e`
- Основа проверки: текущее дерево GitHub, AGENTS.md, ADR-0002/0003, исходное ТЗ v2.0, миграции 0001–0009, API draft, status matrix.
- Локальные команды в рабочей копии ChatGPT не запускались; доступ к файловой системе пользователя отсутствует.

## Выполнено

1. Подтверждено, что каталога `app/` и клиентского frontend v2 в ветке нет.
2. Повторно проверены принятые ADR: Supabase + PostgreSQL и нативный JS с прямым `fetch`. Архитектура не менялась, новые зависимости не добавлялись.
3. Сопоставлены локальный Supabase config и миграции 0001–0009. Подтверждён PostgreSQL major version 17, PostgREST exposed schema `public`, Storage/Realtime/Analytics выключены в локальном профиле.
4. Обновлена архитектурная baseline с разделением реализованной backend-инфраструктуры и будущего frontend.
5. API draft уточнён по сигнатурам RPC и миграции 0009: убрано ожидание client write в `updated_by`, отмечены ограничения ACL и непроверенные runtime endpoints.
6. Подготовлена реализационная спецификация GE-015.1 с модулями, структурой, API/session lifecycle, маршрутами, UX состояниями, адаптивностью, безопасностью и критериями.
7. README и project status синхронизированы с фактическим состоянием.
8. В `.gitignore` добавлено исключение `supabase/.branches/`. Локальный каталог не удалялся.
9. Исторический локальный файл `reports/GE-010-pg17-config-candidate.md` не добавлялся и не удалялся; его статус — локальный untracked, не часть текущего Git tree.

## Изменённые файлы

- `.gitignore`
- `README.md`
- `docs/architecture/overview.md`
- `docs/api/README.md`
- `docs/project-status.md`
- `docs/architecture/GE-015-frontend-architecture.md` (новый)
- `reports/latest-opencode-report.md`

## Проверки

| Проверка | Команда/источник | Результат |
|---|---|---|
| GitHub HEAD и дерево | GitHub API, branch `development` | PASS, исходный HEAD зафиксирован |
| ADR-0002/0003 | чтение файлов GitHub | PASS, решения подтверждены |
| Миграции 0001–0009 | чтение SQL в GitHub | PASS, сигнатуры и ACL сверены на уровне исходников |
| Конфигурация Supabase | `supabase/config.toml` | PASS, major_version 17; exposed schema public |
| Отсутствие frontend | рекурсивное дерево Git | PASS, `app/` отсутствует |
| Документация/ссылки/Markdown lint | локальная проверка | NOT RUN — требуется после pull |
| SQL regression tests | не запускались в рамках GE-015.1 | NOT RUN — не требовалось для документационной задачи |
| Browser/UI tests | не запускались | NOT RUN — frontend пока отсутствует |
| Supabase runtime tests | не запускались | NOT RUN — ранее закрытый GE-013 scope не повторялся |

## Архитектурные риски и ограничения

- Самостоятельная реализация refresh-token lifecycle через fetch требует строгих тестов single-flight, истечения токена, logout и сетевых ошибок.
- Хранение refresh token в localStorage несёт XSS-риск; это рабочее решение ADR, но должно быть явно протестировано и может быть пересмотрено отдельным ADR.
- API draft ещё не является полным runtime-контрактом. Не все REST/RPC/embedding сценарии проверены.
- Нельзя публиковать схему `app` через PostgREST или передавать service_role key клиенту.
- Storage, Realtime, CI, production, rate limiting, load tests и независимый security audit не входят в завершённую задачу.
- Data-model документация всё ещё помечена draft и нуждается в отдельной построчной сверке с миграциями; в GE-015.1 она не объявлена окончательно согласованной.

## Результат

GE-015.1 подготовила документированную основу для frontend foundation. Следующая задача — GE-015.2: создать минимальный frontend shell, безопасную публичную конфигурацию, fetch-клиент, маршрутизатор и базовые стили с unit tests. Перед началом UI-интеграции GE-015.3/015.4 потребуется адресный runtime smoke test соответствующих endpoint.

**Исходный commit:** `429b1491ae9dee049a35f0814371a04079b5ea7e`  
**Итоговый commit GE-015.1:** `332a5e9423d846ce6d9b6282a70e75a58938c9b5` (включает все изменения и итоговый отчёт).
