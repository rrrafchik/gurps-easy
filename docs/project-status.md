# Матрица выполнения проекта GURPS Easy

> Рабочая сводная матрица состояния. Исходное ТЗ v2.0 сохранено отдельно как неизменяемая база требований: [PROJECT_SPEC_v2.0.md](PROJECT_SPEC_v2.0.md), SHA-256 `078d6cabea85da3817612365d15774c20cbfbe835905fceb9d4e0b765c798840`. Критерии первой фазы — в [приёмочной матрице](phase1-acceptance-matrix.md).

Проверяемая рабочая ветка — `development`. Статусы отражают доказательства, а не только наличие кода.

## Сводка

| Область | Статус | Доказательства / ограничения | Следующий шаг |
|---|---|---|---|
| Исходное ТЗ v2.0 | `tested` | Файл сохранён; контрольная сумма зафиксирована | Не изменять оригинал |
| Legacy v1 | `audit_required` | Исходники сохранены и заморожены; независимый аудит не выполнен | Отдельный аудит при необходимости |
| Архитектура и ADR | `implemented` | Supabase + PostgreSQL, нативный JS/fetch; GE-015.1 сверена с миграциями | Поддерживать синхронность |
| PostgreSQL schema | `tested` | Миграции 0001–0009; GE-014 ACL audit PASS; SQL regression runner сообщил PASS на отдельной тестовой БД | Сохранять regression coverage |
| SQL-функции/RPC | `partially_implemented` | Функции кампаний/участников/приглашений существуют; GE-013 проверил ограниченный набор сценариев | GE-015.4 local Supabase smoke tests |
| RLS и права | `tested` | Ограниченные GE-013 JWT-сценарии и GE-014 ACL audit PASS; не полный security audit | Не присваивать `audited` |
| Supabase local | `tested` | Локальный stack и PostgreSQL 17.12 запускались; миграции 0001–0009 синхронизированы | Адресные smoke tests |
| Supabase Auth backend | `tested` | Ограниченные signup/login/current user/refresh/logout сценарии GE-013 | Регрессионно проверять при изменениях |
| Frontend foundation | `tested` | GE-015.2: 14/14 unit tests и 3 syntax checks; GE-015.3: 30/30 unit tests и 4 syntax checks PASS | Не повторять без изменений |
| Auth/session/profile UI | `partially_tested` | Пользователь подтвердил регистрацию, вход и открытие/редактирование профиля в браузере; recovery callback и multi-tab logout не реализованы | Отдельно закрыть recovery flow при необходимости |
| Campaign/member/invitation API and UI | `partially_tested` | GE-015.4: пользователь подтвердил создание кампании/приглашения, вступление второго аккаунта и доступ к разделам; 35/35 JS tests и syntax checks PASS в локальной Windows-среде по пользовательскому выводу. Полная матрица ролей и негативные RPC-сценарии не проверены | GE-015.5: UX и UI permissions |
| Персонажи | `partially_implemented` | GE-016.1–016.4: таблица, RLS/ACL, API, вкладочный редактор, versioned JSON schema v1, structured entries `{id,name,notes}`, нормализация legacy-строк, клиентская и PostgreSQL-валидация; migration 0013 и тесты добавлены, CI ожидает проверки. Локальный Supabase и браузерный smoke test не выполнены. | Проверить CI и локальное применение 0013; затем GE-017 rules engine |\n| GURPS 4e rules engine | `partially_implemented` | GE-017.1: чистые функции для стоимости базовых характеристик и вторичных параметров, явные модификаторы, unit tests; формулы и ограничения описаны в docs/architecture/GE-017-rules-engine.md. CI текущего HEAD ещё проверяется; полный текст Basic Set pp. 14–17 не доступен в используемом preview, поэтому финальная сверка не завершена. | GE-017.2: таблица урона и Basic Lift/encumbrance после сверки источников; затем UI integration |
| Storage / Realtime / Edge Functions | `not_started` | Отключены в локальном config | Только при появлении требований |
| CI | `partially_tested` | GitHub Actions workflow проверяет синтаксис всех JS-модулей и запускает unit tests; последний прогон после добавления GE-016.1: 41/41 PASS (run 49006532821). Интеграционные тесты Supabase и браузерные тесты не включены | Расширить CI после появления browser test harness |
| Self-hosting/backup/restore | `partially_implemented` | Локальный стек запускается; production deployment и восстановление не проверены | Отдельная инфраструктурная задача |
| Документация | `partially_implemented` | Ключевые active docs обновлены; data model и API остаются draft | Обновлять по мере проверки |

## Зафиксированные архитектурные ограничения

1. ADR-0003: нативные HTML/CSS/JS и прямой `fetch`; новые SDK/framework/build tools требуют анализа и согласования.
2. PostgREST публикует только `public`; внутреннюю схему `app` не открывать.
3. После миграции 0009 клиент может менять в `campaign_settings` только `settings`; `token_hash` приглашений недоступен.
4. RLS/ACL/SQL — граница безопасности; скрытие элементов интерфейса не заменяет проверку прав.
5. Refresh token в localStorage — осознанный текущий компромисс с XSS-риском. Не хранить там access token; применять textContent для пользовательских данных и не выводить токены в логи.
6. Независимый security audit не выполнен; статус `audited` не присваивался.
7. Изменения схемы — только append-only миграции. GE-015.4 не добавляет миграций и использует существующие RPC/таблицы.

## Очередь работ

1. Закрыть GE-015.4: локальные unit tests, реальные Supabase RPC/PostgREST сценарии и браузерные проверки с двумя пользователями.
2. GE-015.5: UX/accessibility hardening, отображение разрешений по данным БД, browser tests.
3. CI, self-hosting и backup/restore — отдельными задачами.
4. Игровые модули GURPS 4e — отдельный чистый rules engine с проверяемыми источниками правил.

## Что пока не подтверждено

- GE-015.4: создание кампании, выдача приглашения, вступление второго аккаунта и открытие разделов участников/приглашений подтверждены пользователем; 35/35 JS tests и syntax checks PASS по предоставленному выводу.
- Полная проверка разрешений owner/GM/player, удаления, отзыва/истечения приглашений и архивирования ещё не подтверждена.
- Автоматизированные браузерные проверки GE-015.4/015.5 ещё не выполнены.
- Полная PostgREST/RPC поверхность, rate limiting, production HTTPS/redirects, нагрузка и независимый аудит не проверены.
- Исходное ТЗ v2.0 — историческая база требований; актуальные решения фиксируются в ADR и текущих рабочих документах.
