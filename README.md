# GURPS Easy

Платформа для проведения русскоязычных кампаний по GURPS 4th Edition.

Репозиторий организован как монорепозиторий: замороженная первая версия и новая платформа на Supabase/PostgreSQL живут рядом, но не смешиваются.

## Структура

```text
legacy/       Замороженная версия 1: Node.js + SQLite, собственный HTTP-сервер
app/          Клиент новой версии (GE-015.2; пока не создан)
supabase/     Конфигурация, SQL-миграции и тесты БД
packages/     Будущие переиспользуемые модули (пока отсутствуют)
docs/         Архитектура, ERD, API, RLS, ADR, self-hosting и статус проекта
reports/      Отчёты о задачах и независимые аудиты
```

## Статус разработки

Backend foundation v2 подготовлен: миграции 0001–0009, RLS, RPC, Auth и ограниченные локальные проверки Supabase/PostgreSQL. Это не означает, что пользовательское приложение готово.

| Компонент | Состояние |
|---|---|
| Legacy v1 | Заморожена и сохранена |
| Supabase/PostgreSQL | Миграции 0001–0009; локальный Supabase на PostgreSQL 17.12 запускался |
| SQL regression tests | Полный runner после 0009 сообщил PASS на отдельной тестовой БД |
| Auth/RLS/API | Ограниченный GE-013 runtime scope и GE-014 ACL audit подтверждены; полная поверхность не проверена |
| Frontend v2 | Не реализован; следующий этап GE-015.2 |
| Storage / Realtime / Edge Functions | Не реализованы/не включены в текущем локальном профиле |
| CI | Не настроен |
| Production/self-hosting | Полное развёртывание и backup/restore не проверены |

Подробности: [матрица статуса](docs/project-status.md), [архитектурная baseline](docs/architecture/overview.md), [GE-015.1](docs/architecture/GE-015-frontend-architecture.md).

## Версия 1

Старая версия сохранена в `legacy/` и не развивается:

```powershell
cd legacy
npm.cmd test
npm.cmd start
```

Затем откройте `http://localhost:8000`.

База данных создаётся в `legacy/data/gurps-easy.sqlite` и не попадает в Git. Подробности — в `legacy/README.md`.

## Документация

- [Исходное ТЗ v2.0](docs/PROJECT_SPEC_v2.0.md) — SHA-256: `078d6cabea85da3817612365d15774c20cbfbe835905fceb9d4e0b765c798840`.
- [Матрица статуса](docs/project-status.md).
- [Приёмочная матрица первой фазы](docs/phase1-acceptance-matrix.md).
- [Архитектура](docs/architecture/overview.md).
- [Спецификация GE-015.1](docs/architecture/GE-015-frontend-architecture.md).
- [ADR](docs/adr/).
- [API draft](docs/api/README.md).
- [Правила проекта](AGENTS.md).

## Требования

- Node.js 24.15.0+ — для legacy и будущих JS-инструментов.
- Supabase CLI 3.6.0 в локально проверенной конфигурации; PostgreSQL major version 17.
- Для новой версии — Supabase (облако или self-hosted) и PostgreSQL.
- Локальная SQL тестовая БД — отдельная от локального Supabase и dev базы.

## Ветки

- `main` — стабильная версия;
- `development` — интеграционная рабочая ветка.

Обычные commit/push в `development` разрешены. В `main` попадают только проверенные стабильные изменения. Не выполнять force push или необратимые операции без отдельного разрешения.

## Лицензия

Не определена. До публичного выпуска требуется решение владельца продукта.
