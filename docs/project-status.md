# Матрица выполнения проекта GURPS Easy

> Рабочая сводная матрица состояния проекта. Оригинал ТЗ v2.0 опубликован в [docs/PROJECT_SPEC_v2.0.md](PROJECT_SPEC_v2.0.md) (SHA-256: `078d6cabea85da3817612365d15774c20cbfbe835905fceb9d4e0b765c798840`). Все критерии раздела 23 вынесены в отдельную [приёмочную матрицу первой фазы](phase1-acceptance-matrix.md).

Проверенная ветка: `development`. Текущий HEAD фиксируется в GitHub после документационного коммита.

Статусы: `not_started`, `partially_implemented`, `implemented`, `tested`, `audit_required`, `audited`, `blocked`.

## Связанные документы

- [Приёмочная матрица первой фазы](phase1-acceptance-matrix.md).
- [Исходное ТЗ v2.0](PROJECT_SPEC_v2.0.md).
- [Архитектура](architecture/overview.md).
- [Спецификация GE-015.1](architecture/GE-015-frontend-architecture.md).
- [Последний технический отчёт](../reports/latest-opencode-report.md).

## Сводка

| Область | Статус | Доказательства / замечания | Следующий шаг |
|---|---|---|---|
| Сохранение исходного ТЗ v2.0 | `tested` | Файл присутствует; SHA-256 контрольной копии сохранён | Не изменять оригинал |
| Legacy v1 | `audit_required` | Исходники сохранены; актуальный полный прогон не выполнялся | Отдельный независимый аудит |
| Структура репозитория | `partially_implemented` | `legacy/`, `supabase/`, `docs/`, `reports/`; `app/` пока отсутствует | Создать frontend foundation в GE-015.2 |
| Архитектура и ADR | `implemented` | ADR-0002/0003 приняты; GE-015.1 сверена с миграциями и локальными evidence | Дальше — API smoke tests и frontend |
| PostgreSQL schema | `tested` | Миграции 0001–0009 применены к локальному Supabase DB; GE-014 read-only privilege audit PASS; полный SQL runner после 0009 сообщил `All database tests passed.` на отдельной тестовой БД | Сохранять regression coverage |
| SQL-функции/RPC | `partially_implemented` | Набор функций реализован; GE-013 проверил ограниченные сценарии; полная поверхность RPC не проверена | Адресные smoke tests по мере реализации |
| RLS и права | `tested` | GE-013 ограниченные JWT-сценарии и GE-014 ACL audit PASS; не полный security audit | Не присваивать `audited` |
| Supabase local | `tested` | Локальный stack и PostgreSQL 17.12 запускались; миграции 0001–0009 синхронизированы; проект не связан с remote | Проверять только необходимые сценарии |
| Supabase Auth | `tested` | Signup/login/current user/refresh/logout подтверждены в GE-013 | Повторная проверка в UI GE-015.3 |
| PostgREST | `partially_implemented` | Root OpenAPI и отдельные REST/RPC запросы подтверждены; полная поверхность не проверена | Smoke tests GE-015.3/015.4 |
| Storage / Realtime / Edge Functions | `not_started` | Отключены в локальном config; не подтверждены как реализованные | Отложить до требований MVP |
| Основные функции кампаний | `tested` | Согласованные сценарии GE-013 прошли; полная функциональность не доказана | Интеграция в UI |
| UI v2 | `not_started` | Ветка не содержит `app/`; браузерные сценарии не запускались | GE-015.2 |
| Игровые модули GURPS 4e | `not_started` | Не реализованы; текущая задача не меняет правила/движок | После базового продукта |
| CI | `not_started` | Workflow CI не обнаружен в дереве | Отдельная задача |
| Self-hosting/backup/restore | `partially_implemented` | Локальный стек запускается; чистое серверное развёртывание и восстановление не проверены | Отдельная инфраструктурная задача |
| Документация | `implemented` | Обновлены архитектурная baseline, API draft, статус проекта и GE-015.1 | Продолжать синхронизацию с кодом |

## Архитектурные замечания

1. ADR-0003 закрепляет нативный JavaScript и прямой `fetch`; добавление SDK/фреймворка требует отдельного ADR и явного согласования.
2. В миграции 0009 ограничены права на колонки. Клиент не передаёт `updated_by` при обновлении настроек; `token_hash` недоступен.
3. Внутренние функции доступа находятся в `app`; схему `app` не публиковать через PostgREST.
4. API README остаётся draft: часть endpoint контрактов ещё не прошла runtime smoke tests.
5. Независимый security audit не выполнен; статус `audited` не присваивался.

## Очередь работ

1. GE-015.2 — frontend foundation (конфигурация, API client, router, базовый UI и unit tests).
2. GE-015.3 — Auth, session lifecycle, profile и local runtime tests.
3. GE-015.4 — кампании, участники, приглашения.
4. CI, self-hosting и backup/restore — отдельными задачами.
5. Полная сверка с ТЗ и независимый аудит.

## Ограничения

- GE-015.1 — документационная/архитектурная задача; тесты браузера и локальный Supabase в её рамках не запускались.
- Изменения ещё требуют локальной проверки после синхронизации.
- Runtime и ACL результаты основаны на ранее предоставленных пользователем выводах и опубликованных SQL; ChatGPT не запускал локальные команды.
- Полная PostgREST/RPC поверхность, rate limiting, production, load tests, Storage, Realtime и независимый аудит не проверены.
- Оригинал ТЗ v2.0 остаётся первичным источником требований.
