# Матрица выполнения проекта GURPS Easy

> Рабочая сводная матрица состояния. Исходное ТЗ v2.0 сохранено отдельно как неизменяемая база требований: [PROJECT_SPEC_v2.0.md](PROJECT_SPEC_v2.0.md), SHA-256 `078d6cabea85da3817612365d15774c20cbfbe835905fceb9d4e0b765c798840`. Критерии первой фазы — в [приёмочной матрице](phase1-acceptance-matrix.md).

Проверяемая рабочая ветка — `development`. Статусы отражают доказательства, а не только наличие кода.

## Сводка

| Область | Статус | Доказательства / ограничения | Следующий шаг |
|---|---|---|---|
| Исходное ТЗ v2.0 | `tested` | Файл сохранён; контрольная сумма зафиксирована | Не изменять оригинал |
| Legacy v1 | `audit_required` | Исходники сохранены и заморожены; независимый аудит не выполнен | Отдельный аудит при необходимости |
| Архитектура и ADR | `implemented` | Supabase + PostgreSQL, нативный JS/fetch; GE-015.1 сверена с миграциями | Поддерживать синхронность |
| PostgreSQL schema | `tested` | Миграции 0001–0019; SQL regression suite проходит; read-only GE-014 ACL audit проходит против локальной Supabase; GE-019.7 state schema проходит локальную проверку | Сохранять regression coverage |
| SQL-функции/RPC | `partially_implemented` | Функции кампаний/участников/приглашений существуют; GE-013 проверил ограниченный набор сценариев | GE-015.4 local Supabase smoke tests |
| RLS и права | `tested` | Ограниченные GE-013 JWT-сценарии и GE-014 ACL audit PASS; не полный security audit | Не присваивать `audited` |
| Supabase local | `tested` | Локальный stack и PostgreSQL 17.12 запускались; миграции 0001–0009 синхронизированы | Адресные smoke tests |
| Supabase Auth backend | `tested` | Ограниченные signup/login/current user/refresh/logout сценарии GE-013 | Регрессионно проверять при изменениях |
| Frontend foundation | `tested` | GE-015.2: 14/14 unit tests и 3 syntax checks; GE-015.3: 30/30 unit tests и 4 syntax checks PASS | Не повторять без изменений |
| Auth/session/profile UI | `partially_tested` | Пользователь подтвердил регистрацию, вход и редактирование профиля; GE-020 закрыта 2026-12-20: обычный клик Mailpit, PKCE callback, смена пароля и повторный вход успешны; multi-tab logout не реализован | Продолжать по дорожной карте; отдельно планировать multi-tab logout |
| Campaign/member/invitation API and UI | `partially_tested` | GE-015.4: пользователь подтвердил создание кампании/приглашения, вступление второго аккаунта и доступ к разделам; 35/35 JS tests и syntax checks PASS по пользовательскому выводу. GE-015.5: unit tests покрывают owner/GM/player permission UI matrix; полный ручной браузерный role smoke test не выполнен. | Отдельно выполнить browser smoke с owner/GM/player и сверить негативные RPC-сценарии |
| Персонажи | `partially_implemented` | GE-019.6 (CI 50645383858), GE-019.7 (CI 50646197093), GE-019.8 (CI 50646770404), GE-019.9 (CI 50647015850) опубликованы; 130/130 JS, полный SQL suite и Chrome legacy/quick-access smoke PASS | Продолжать по дорожной карте |
| GURPS 4e rules engine | `tested` | GE-017.1–017.3 реализованы и проверены в согласованном объёме. Пользователь подтвердил надёжность русского Basic Set Fourth Edition; страницы 14–17 визуально сверены, расхождений с реализацией нет. Официальные `GURPS Update` pp. 2–3 и publisher-hosted `GURPS Lite` 4e pp. 5–6, 22 дополнительно подтверждают формулы, Damage ST 1–20 и encumbrance. Это пользовательская гарантия источника, не независимая библиографическая аутентификация перевода. Покрыты все строки damage ST 40–100 и промежутки. Целевой набор 17/17, JS 132/132; CI #223 / run 50829005769 PASS для `64389f459443e5e947d321803883d3d4a9a78939`. | GE-017 закрыта для реализованного объёма; новые механики требуют отдельного задания и проверки |
| Storage / Realtime / Edge Functions | `not_started` | Отключены в локальном config | Только при появлении требований |
| CI | `tested` | GitHub Actions run 50640127020 для `33b991c9d6a399b1d7d3c3c8f35d9403e35ad3d9` завершён успешно: JavaScript и database jobs, включая миграции и SQL regression suite. Браузерные тесты и полноценный runtime Supabase Auth/PostgREST пока не входят в CI | Добавлять runtime coverage только по мере согласованной необходимости |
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

1. GE-015.5: дождаться CI для permission-gated UI unit coverage; затем отдельно выполнить browser smoke owner/GM/player.
2. Расширить браузерное тестирование и проверить полный набор ролей/permissions.
3. Self-hosting, backup/restore и production hardening — отдельными задачами.

## Что пока не подтверждено

- GE-015.4: создание кампании, выдача приглашения, вступление второго аккаунта и открытие разделов участников/приглашений подтверждены пользователем; 35/35 JS tests и syntax checks PASS по предоставленному выводу.
- Ручной браузерный smoke test полной матрицы owner/GM/player, удаления, отзыва/истечения приглашений и архивирования ещё не подтверждён; текущие GE-015.5 unit tests проверяют показ/скрытие UI controls.
- Автоматизированные браузерные проверки GE-015.4/015.5/016/017 ещё не выполнены.
- Полная PostgREST/RPC поверхность, rate limiting, production HTTPS/redirects, нагрузка и независимый аудит не проверены.
- Исходное ТЗ v2.0 — историческая база требований; актуальные решения фиксируются в ADR и текущих рабочих документах.
