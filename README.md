# GURPS Easy

Платформа для проведения русскоязычных кампаний по GURPS 4th Edition.

Репозиторий содержит замороженную первую версию и новую платформу v2 на Supabase/PostgreSQL. Они сосуществуют, но не смешивают код и данные.

## Структура

```text
legacy/       Замороженная версия 1: Node.js + SQLite
app/          Клиент v2: нативные HTML/CSS/ES modules
supabase/     Конфигурация, SQL-миграции и тесты БД
docs/         ТЗ, архитектура, API, RLS, ADR и статус
reports/      Актуальный отчёт OpenCode и проверочные материалы
```

## Статус разработки

Backend foundation v2 подготовлен: миграции 0001–0009, RLS, RPC, Auth и ограниченные локальные проверки Supabase/PostgreSQL.

| Компонент | Состояние |
|---|---|
| Legacy v1 | Заморожена и сохранена |
| Supabase/PostgreSQL | Миграции 0001–0009; локальный Supabase на PostgreSQL 17.12 запускался |
| SQL regression tests | Полный runner после 0009 сообщил PASS на отдельной тестовой БД |
| Auth/RLS/API | Ограниченный GE-013 runtime scope и GE-014 ACL audit подтверждены; полная поверхность не проверена |
| Frontend foundation | Реализованы transport, router, базовые стили; 14 unit tests и syntax checks прошли локально |
| Auth/session/profile UI | Начальная реализация GE-015.3 опубликована; ожидает локального прогона новых тестов и Supabase smoke tests |
| Кампании/персонажи/GURPS engine | UI и игровые модули ещё не реализованы |
| Storage / Realtime / Edge Functions | Не включены в текущем локальном профиле |
| CI | Не настроен |
| Production/self-hosting | Полное развёртывание и backup/restore не проверены |

Подробности: [матрица статуса](docs/project-status.md), [архитектура](docs/architecture/overview.md), [спецификация фронтенда](docs/architecture/GE-015-frontend-architecture.md).

## Версия 1

Старая версия сохранена в `legacy/` и не развивается:

```powershell
cd legacy
npm.cmd test
npm.cmd start
```

Затем откройте `http://localhost:8000`. База создаётся в `legacy/data/gurps-easy.sqlite` и не попадает в Git.

## Документация и вход в работу

- [Дневник разработки и инструкция по восстановлению контекста для ChatGPT Work](docs/DEVELOPMENT-DIARY.md) — обязательная точка входа: прочитать разделы 1–5, актуальный реестр и раздел 20 перед продолжением разработки.
- [Исходное ТЗ v2.0](docs/PROJECT_SPEC_v2.0.md) — неизменяемая исходная база требований; SHA-256: `078d6cabea85da3817612365d15774c20cbfbe835905fceb9d4e0b765c798840`.
- [Матрица статуса](docs/project-status.md).
- [Приёмочная матрица первой фазы](docs/phase1-acceptance-matrix.md).
- [Архитектура](docs/architecture/overview.md).
- [Спецификация фронтенда](docs/architecture/GE-015-frontend-architecture.md).
- [ADR](docs/adr/).
- [API draft](docs/api/README.md).
- [Правила проекта](AGENTS.md).

## Требования

- Node.js 24.15.0+ — рекомендуемая локальная версия проекта.
- Supabase CLI 3.6.0 в локально проверенной конфигурации; PostgreSQL major version 17.
- Для v2 — Supabase (облако или self-hosted) и PostgreSQL.
- Локальная SQL тестовая БД должна быть отдельной от dev базы и локального Supabase.

## Ветки

- `main` — стабильная версия.
- `development` — интеграционная рабочая ветка.

Обычные commit/push в `development` разрешены. Не выполнять force push или необратимые операции без отдельного разрешения.

## Лицензия

Не определена. До публичного выпуска требуется решение владельца продукта.
