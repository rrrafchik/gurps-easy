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

Платформа v2 развивается на Supabase/PostgreSQL. Ветка development содержит append-only миграции 0001–0026, RLS/RPC, Auth, кампании, персонажей, игровые комнаты, броски, материалы и инвентарь. Подробный актуальный статус указан в docs/project-status.md.

| Компонент | Состояние |
|---|---|
| Legacy v1 | Заморожена и сохранена |
| Supabase/PostgreSQL | Append-only миграции 0001–0026; SQL regression suite запускается в CI |
| Auth/RLS/API | Реализованы Auth, RLS и ограниченные RPC; полный независимый security audit не выполнен |
| Frontend v2 | Нативные HTML/CSS/ES modules без сборщика |
| Кампании и участники | Реализованы создание кампаний, роли и приглашения; Owner/GM/Player UI smoke подтверждён пользователем |
| Персонажи | Карточки, структурированные разделы, HP/FP state и GM overview; GE-021–025 ожидают общей ручной приёмки |
| Игровая комната | Одна постоянная комната кампании, lifecycle сессий и журнал событий |
| Броски | Физические и электронные 3d6, GM requests, серверная фильтрация приватных полей |
| Материалы | NPC, локации, заметки и map metadata; Storage uploads/map viewer/markers пока не включены |
| Инвентарь | Списковый инвентарь, количество, carried, фильтры, сортировка, typed weapon/armor metadata |
| CI | GitHub Actions: JavaScript и database jobs, миграции и SQL regression suite |
| Self-hosting/backup/restore | Эксплуатационный baseline документируется; production deployment и полный restore drill не проверены |

Подробности: [матрица статуса](docs/project-status.md), [архитектура](docs/architecture/overview.md), [единая ручная приёмка GE-021–025](docs/testing/GE-021-025-manual-acceptance.md), [эксплуатационный baseline GE-026](docs/architecture/GE-026-operational-readiness.md).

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

- Node.js — локальный frontend static server и JS test runner; используйте версию, принятую в текущем окружении проекта.
- Supabase CLI и PostgreSQL major version 17 для локального Supabase stack.
- Для v2 — Supabase (облако или self-hosted) и PostgreSQL.
- Локальная SQL тестовая БД должна быть отдельной от dev базы и локального Supabase.

## Ветки

- `main` — стабильная версия.
- `development` — интеграционная рабочая ветка.

Обычные commit/push в `development` разрешены. Не выполнять force push или необратимые операции без отдельного разрешения.

## Лицензия

Исходный код проекта и документация, созданная для проекта, распространяются по условиям [MIT License](LICENSE).

MIT не предоставляет прав на материалы третьих лиц. В частности, упоминания GURPS, защищённые тексты, переводы, изображения и другие материалы из публикаций Steve Jackson Games не становятся свободными для копирования или распространения из-за наличия этой лицензии. Справочные данные в `data/reference/` и любые другие файлы с отдельными источниками или условиями использования необходимо оценивать отдельно; указание книги и страницы само по себе не означает разрешения на воспроизведение её материалов.

Если отдельный файл содержит собственную лицензию, уведомление об авторских правах или условия третьей стороны, применяются эти отдельные условия.