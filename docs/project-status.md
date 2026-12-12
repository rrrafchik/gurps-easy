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
| SQL-функции/RPC | `partially_implemented` | Функции реализованы; GE-013 проверил ограниченный набор сценариев | Проверять контракты по мере UI-интеграции |
| RLS и права | `tested` | Ограниченные GE-013 JWT-сценарии и GE-014 ACL audit PASS; не полный security audit | Не присваивать `audited` |
| Supabase local | `tested` | Локальный stack и PostgreSQL 17.12 запускались; миграции 0001–0009 синхронизированы | Только адресные smoke tests |
| Supabase Auth backend | `tested` | Ограниченные signup/login/current user/refresh/logout сценарии проверены в GE-013 | Повторить интеграционные сценарии с новым клиентом |
| PostgREST | `partially_implemented` | Часть endpoint подтверждена; полная поверхность не проверена | GE-015.4 |
| Frontend foundation | `tested` | GE-015.2: 14/14 unit tests и 3 syntax checks PASS в локальной Windows рабочей копии | Не повторять без изменений |
| Auth API/session/profile | `implemented` | Начальная реализация GE-015.3 опубликована; новые тесты ещё не запускались локально | Unit tests и Supabase smoke tests |
| Auth/profile UI | `implemented` | Формы входа/регистрации/recovery, профиль, выход добавлены; браузерная проверка не выполнена | Локальный запуск и проверка |
| Кампании/участники/приглашения UI | `not_started` | Только маршруты-заглушки | GE-015.4 |
| Персонажи и GURPS 4e engine | `not_started` | Игровые механики не реализованы | После базовых модулей |
| Storage / Realtime / Edge Functions | `not_started` | Отключены в локальном config | Только при появлении требований |
| CI | `not_started` | Workflow CI отсутствует | Отдельная задача |
| Self-hosting/backup/restore | `partially_implemented` | Локальный стек запускается; production deployment и восстановление не проверены | Отдельная инфраструктурная задача |
| Документация | `partially_implemented` | Ключевые active docs обновлены; data model и API остаются draft | Обновлять по мере проверки |

## Зафиксированные архитектурные ограничения

1. ADR-0003: нативные HTML/CSS/JS и прямой `fetch`; новые SDK/framework/build tools требуют анализа и согласования.
2. PostgREST публикует только `public`; внутреннюю схему `app` не открывать.
3. После миграции 0009 клиент может менять в `campaign_settings` только `settings`; `token_hash` приглашений недоступен.
4. RLS/ACL/SQL — граница безопасности; скрытие элементов интерфейса не заменяет проверку прав.
5. Refresh token в localStorage — осознанный текущий компромисс с XSS-риском. Не хранить там access token; применять textContent для пользовательских данных и не выводить токены в логи.
6. Независимый security audit не выполнен; статус `audited` не присваивался.

## Очередь работ

1. Закрыть GE-015.3: unit tests, локальный Supabase Auth smoke tests и браузерная проверка.
2. GE-015.4: кампании, участники, приглашения и адресные API tests.
3. GE-015.5: UX/accessibility hardening и browser tests.
4. CI, self-hosting и backup/restore — отдельными задачами.
5. Игровые модули GURPS 4e — отдельный чистый rules engine с проверяемыми источниками правил.

## Что пока не подтверждено

- Новые GE-015.3 unit tests не запускались в локальной рабочей копии.
- Браузерные сценарии и фактическая интеграция с локальным Supabase для нового Auth UI не проверялись.
- Password recovery email и callback/new-password screen не реализованы полностью.
- Полная PostgREST/RPC поверхность, rate limiting, production, load tests, Storage, Realtime и независимый аудит не проверены.
- Исходное ТЗ v2.0 — историческая база требований; актуальные решения фиксируются в ADR и текущих рабочих документах.
