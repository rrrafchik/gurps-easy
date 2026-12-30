# Матрица выполнения проекта GURPS Easy

> Рабочая сводная матрица состояния. Исходное ТЗ v2.0 сохранено отдельно как неизменяемая база требований: [PROJECT_SPEC_v2.0.md](PROJECT_SPEC_v2.0.md), SHA-256 `078d6cabea85da3817612365d15774c20cbfbe835905fceb9d4e0b765c798840`. Критерии первой фазы — в [приёмочной матрице](phase1-acceptance-matrix.md).

Проверяемая рабочая ветка — `development`. Статусы отражают доказательства, а не только наличие кода.

## Сводка

| Область | Статус | Доказательства / ограничения | Следующий шаг |
|---|---|---|---|
| Исходное ТЗ v2.0 | `tested` | Файл сохранён; контрольная сумма зафиксирована | Не изменять оригинал |
| Legacy v1 | `audit_required` | Исходники сохранены и заморожены; независимый аудит не выполнен | Отдельный аудит при необходимости |
| Архитектура и ADR | `implemented` | Supabase + PostgreSQL, нативный JS/fetch; GE-015.1 сверена с миграциями | Поддерживать синхронность |
| PostgreSQL schema | `tested` | Append-only migrations 0001–0028; GE-027 migration and full SQL regression PASS in run 51652431706. GE-021 state overview and GE-022 session invariant covered by SQL tests | Сохранять regression coverage |
| SQL-функции/RPC | `partially_implemented` | Функции кампаний/участников/приглашений существуют; GE-013 проверил ограниченный набор сценариев | GE-015.4 local Supabase smoke tests |
| RLS и права | `tested` | Ограниченные GE-013 JWT-сценарии и GE-014 ACL audit PASS; не полный security audit | Не присваивать `audited` |
| Supabase local | `tested` | Локальный stack и PostgreSQL 17.12 запускались; миграции 0001–0009 синхронизированы | Адресные smoke tests |
| Supabase Auth backend | `tested` | Ограниченные signup/login/current user/refresh/logout сценарии GE-013 | Регрессионно проверять при изменениях |
| Frontend foundation | `tested` | GE-015.2: 14/14 unit tests и 3 syntax checks; GE-015.3: 30/30 unit tests и 4 syntax checks PASS | Не повторять без изменений |
| Auth/session/profile UI | `partially_tested` | Пользователь подтвердил регистрацию, вход и редактирование профиля; GE-020 закрыта 2026-12-20: обычный клик Mailpit, PKCE callback, смена пароля и повторный вход успешны; multi-tab logout не реализован | Продолжать по дорожной карте; отдельно планировать multi-tab logout |
| Campaign/member/invitation API and UI | `tested` | GE-015.4: пользователь подтвердил создание кампании/приглашения, вступление второго аккаунта и доступ к разделам. GE-015.5: unit tests покрывают owner/GM/player permission UI matrix; пользователь подтвердил успешную ручную проверку интерфейса и доступных действий под аккаунтами Owner, GM и Player в Chrome. | При изменениях прав повторять role smoke; отдельно проверять серверные негативные RPC-сценарии |
| Персонажи | `partially_implemented` | GE-027.4 self-service ST/DX/IQ/HT и вторичных характеристик подтверждён локально пользователем. В feature branch `ge-027-5-skill-advancement` добавлена GE-027.5: структурированные навыки, таблица стоимости GURPS p.170, CP RPC/ledger, idempotency, GM notifications, session journal и SQL regression test 18. GitHub Actions run 52604126110 PASS: JS, migrations, SQL regression suite, GE-014; локальная миграция 0036 и browser acceptance pending. Default-based skills, techniques, Talents modifiers не входят в этот срез. GE-027.6 first slice added in stacked branch: campaign trait catalog, fixed/per-level advantage purchase, no-refund decreases, disadvantage addition without CP credit and paid buy-off, RPC protection, GM notifications and session journal; GitHub Actions run 52725601214 PASS (JS, migrations, SQL regression test 19, GE-014); local/browser acceptance pending | Завершить CI, локальную Supabase/PostgREST и Owner/GM/Player acceptance; сверить Basic Set pp.168–170 по русскому экземпляру; расширять GE-027.6 modifiers/trait effects only after rule review |
| GURPS 4e rules engine | `tested` | GE-017.1–017.3 реализованы и проверены в согласованном объёме. Пользователь подтвердил надёжность русского Basic Set Fourth Edition; страницы 14–17 визуально сверены, расхождений с реализацией нет. Официальные `GURPS Update` pp. 2–3 и publisher-hosted `GURPS Lite` 4e pp. 5–6, 22 дополнительно подтверждают формулы, Damage ST 1–20 и encumbrance. Это пользовательская гарантия источника, не независимая библиографическая аутентификация перевода. Покрыты все строки damage ST 40–100 и промежутки. Целевой набор 17/17, JS 132/132; CI #223 / run 50829005769 PASS для `64389f459443e5e947d321803883d3d4a9a78939`. | GE-017 закрыта для реализованного объёма; новые механики требуют отдельного задания и проверки |
| Storage / Realtime / Edge Functions | `not_started` | Отключены в локальном config | Только при появлении требований |
| CI | `tested` | GitHub Actions run 50640127020 для `33b991c9d6a399b1d7d3c3c8f35d9403e35ad3d9` завершён успешно: JavaScript и database jobs, включая миграции и SQL regression suite. Браузерные тесты и полноценный runtime Supabase Auth/PostgREST пока не входят в CI | Добавлять runtime coverage только по мере согласованной необходимости |
| Self-hosting/backup/restore | `backup_helper_added` | GE-026: добавлены `scripts/backup-local-supabase.ps1` и `scripts/verify-local-supabase-backup.ps1`: PostgreSQL dump, Auth DB records, global roles без password hashes, manifest, SHA-256 и pg_restore archive-list validation. Скрипт и restore drill ещё не запускались/не подтверждены; внешние Storage files и deployment secrets не включены | Проверить backup helper на локальном стеке; отдельно выполнить restore drill в чистом staging окружении |
| Документация | `partially_implemented` | GE-024.4 NPC import и GE-027 CP/advancement progress documented; GE-026 staging/restore остаётся внешне заблокированным до отдельного окружения | Синхронизировать статусы с фактическим CI и ручной приёмкой |

## Активная разработка и согласованная очередь

- **GE-021:** реализация HP/FP и GM group overview опубликована; owner-only writes, server-filtered overview RPC, API tests и SQL regression покрыты. Базовые максимумы берутся из ST/HT; купленные дополнительные уровни HP/FP пока не моделируются. Ручная приёмка и role regressions отложены до общего тестирования после GE-025. Спецификация: `docs/architecture/GE-021-character-current-state.md`.
- **GE-022:** постоянная комната, единая навигация по обзору/персонажам/участникам/приглашениям, управление lifecycle сессий, read-only список для Player, серверный инвариант одной active session и ленивый просмотр журнала реализованы. Разделы бросков/материалов зарезервированы под GE-023/024. Автоматический CI проверяется; ручная приёмка отложена до GE-025. `docs/architecture/GE-022-campaign-room.md`.
- **GE-023:** реализован вертикальный срез: GM roll requests для attribute/skill/attack, physical/digital 3d6, self-initiated ST/DX/IQ/HT, idempotency, серверная фильтрация приватных полей. Точная страница Basic Set для success rolls не подтверждена; критические/автоматические результаты не рассчитываются. Skill/attack base target задаёт GM вручную, пока skill schema остаётся свободным текстом. JS/SQL regression и GitHub Actions run 51125146892 PASS; ручная приёмка после GE-025. `docs/architecture/GE-023-rolls.md`.
- **GE-024:** базовый срез общей библиотеки NPC/location/note и map metadata реализован: migration 0025, server-side GM/player field projections, CRUD/visibility/archive RPC, экран материалов и SQL privacy regression. Storage upload, map image viewer/markers и связанные материалы отложены до отдельной проверки Supabase Storage/self-hosting. Финальный GitHub Actions run 51127928079: JavaScript и database jobs PASS. `docs/architecture/GE-024-campaign-materials.md`.
- **GE-025:** согласованный безопасный объём реализован: списковый инвентарь, quantity, carried, поиск/фильтры/сортировка/сводка, типизированные текстовые поля weapon/armor, отметка equipped, клиентская и SQL-валидация (migration 0026). Legacy schema v2 остаётся совместимой; масса сохраняет семантику общей массы записи. CI run 51142857805: JavaScript и database PASS. Автоматические слоты, совместимость и расчёт DR/боевых параметров не включены без проверки первоисточника; это отдельный будущий объём, а не скрыто реализованное правило. Ручная приёмка всех GE-021–025 отложена до общего цикла. `docs/architecture/GE-025-inventory-equipment.md`.

GE-022–GE-024 реализованы в зафиксированном объёме; GE-024 базовый срез подтверждён CI. GE-025 завершён в согласованном безопасном объёме и CI-проверен. Ручная приёмка GE-021–025 проводится единым циклом. Ручная приёмка GE-021–GE-025 не считается завершённой до выполнения `docs/testing/GE-021-025-manual-acceptance.md`.

## Зафиксированные архитектурные ограничения

1. ADR-0003: нативные HTML/CSS/JS и прямой `fetch`; новые SDK/framework/build tools требуют анализа и согласования.
2. PostgREST публикует только `public`; внутреннюю схему `app` не открывать.
3. После миграции 0009 клиент может менять в `campaign_settings` только `settings`; `token_hash` приглашений недоступен.
4. RLS/ACL/SQL — граница безопасности; скрытие элементов интерфейса не заменяет проверку прав.
5. Refresh token в localStorage — осознанный текущий компромисс с XSS-риском. Не хранить там access token; применять textContent для пользовательских данных и не выводить токены в логи.
6. Независимый security audit не выполнен; статус `audited` не присваивался.
7. Изменения схемы — только append-only миграции. GE-015.4 не добавляет миграций и использует существующие RPC/таблицы.

## Очередь работ

1. GE-027: завершить CI и ручную приёмку self-service CP progression; далее структурировать навыки/преимущества и их цены по GURPS 4e. Approval queues и campaign advancement policies отменены.
2. Применить migrations 0027–0028 на локальном Supabase и провести Chrome проверку NPC/CP с ролями Owner/GM/Player; затем выполнить отложенную общую приёмку GE-021–GE-025.
3. GE-026: staging deployment и backup/restore drill остаются следующим инфраструктурным этапом; требуется отдельное staging окружение и согласованный сервер/доступ. Не объявлять production readiness до фактического восстановления.

## Что пока не подтверждено

- GE-015.4: создание кампании, выдача приглашения, вступление второго аккаунта и открытие разделов участников/приглашений подтверждены пользователем; 35/35 JS tests и syntax checks PASS по предоставленному выводу.
- Пользователь подтвердил ручную проверку в Chrome под Owner, GM и Player: просмотр кампании и соответствующие разделы/действия по ролям работают ожидаемо. Отдельные сценарии удаления, отзыва/истечения приглашений и архивирования не детализированы в подтверждении; не считать их отдельно проверенными без явного результата.
- Автоматизированные браузерные проверки GE-015.4/015.5/016/017 ещё не выполнены.
- Полная PostgREST/RPC поверхность, rate limiting, production HTTPS/redirects, нагрузка и независимый аудит не проверены.
- Исходное ТЗ v2.0 — историческая база требований; актуальные решения фиксируются в ADR и текущих рабочих документах.


## Дополнение по активной feature-ветке (2026-12-30)

В stacked branch `ge-027-7-cp-ledger-history` поверх GE-027.6 добавлена GE-027.7: read-only история последних CP ledger операций для владельца персонажа и GM. Migration 0038, API, character sheet UI, SQL test 20, API test и GE-014/GE-008 allowlists добавлены. Ветка также содержит UI correction GE-027.5 для навыков на Will/Per. GitHub Actions run 52791348877 на полном head: JS syntax, 191/191 unit tests, migrations, SQL regression suite включая test 20 и GE-014 PASS; локальная Supabase/PostgREST и браузерная Owner/GM/Player приёмка пока pending. Ветка `development` не менялась.


## GE-027.8 — активная feature-ветка (2026-12-30)

В `ge-027-8-trait-modifiers` добавлена поддержка GM-defined enhancements/limitations для преимуществ, серверный расчёт модифицированной цены и интерфейсы настройки/выбора. Append-only migration 0039; pure rules/API/SQL tests добавлены, но по просьбе пользователя не запускались. Локальная база не обновлялась. Источник GURPS — Basic Set p. 101, пока предварительно сверенный по англоязычной копии. Ветка `development` не менялась.


## GE-027.9 — активная feature-ветка (2026-12-30)

В `ge-027-9-trait-history` поверх GE-027.8 добавлена постоянная история catalog-backed изменений преимуществ/недостатков, включая операции без CP movement. Migration 0040, trigger, read-only RPC, character-sheet history UI, API/SQL tests и security allowlists добавлены. Тесты намеренно не запускались по просьбе пользователя; локальная база не менялась. Ветка `development` не менялась.


## GE-027.10 — активная feature-ветка (2026-12-30)

Добавлена серверная поддержка campaign-defined prerequisites и несовместимостей catalog-backed черт, UI редактора мастера и regression tests. Тесты не запускались по просьбе пользователя; migration 0041 не применялась к локальной Supabase. Ветка `development` не менялась.


**GE-027.10 уточнение:** ограничения каталога черт не замораживаются после покупки; мастер свободно редактирует их, а договорённости по уже созданным персонажам остаются вне автоматических workflow платформы.


**GE-027.10 уточнение:** prerequisites/incompatibilities — подсказки, не блокирующие операции персонажа; мастер редактирует их свободно. Изменения ещё требуют CI и локальной проверки.



## GE-027.11 — единая общесайтовая библиотека (2026-12-30)

Создана feature branch ge-027-11-global-library поверх GE-027.10. Добавлена migration 0042 с глобальной таблицей материалов и RPC чтения/поиска и сохранения Homebrew. Добавлены API-клиент, экран библиотеки, поиск/категории, просмотр описаний, Homebrew-форма и навигация. Интеграция pickers редактора персонажа, импорт и наполненный контент ещё не готовы. API unit tests добавлены, но не запускались. Тесты не запускались; локальная база не обновлялась; development не менялась. Подробности: [GE-027.11-global-library.md](architecture/GE-027.11-global-library.md).


GE-027.11 дополнена первым интеграционным шагом: глобальная библиотека навыков подключена к вкладке «Навыки» редактора персонажа. Преимущества и недостатки пока не переведены с campaign catalog; это явно остаётся следующим этапом.

GE-027.11: общая библиотека подключена к навыкам, преимуществам и недостаткам в редакторе персонажа. Для черт добавлена серверная операция развития с проверкой стоимости, списанием CP, idempotency, уведомлением GM и записью в журнал активной сессии. Legacy campaign trait entries сохраняются для совместимости. Импорт и наполнение библиотеки остаются следующими задачами; тесты добавлены, но ожидают общего запуска.


GE-027.11 дополнение: категория «Причуды» выделена отдельно от недостатков, добавлена в общую библиотеку и редактор персонажа. Migration 0044 ожидает локального применения; заполнение каталога готовыми записями остаётся отдельной задачей после предоставления разрешённого набора исходных данных.
