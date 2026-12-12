# Матрица выполнения проекта GURPS Easy

> Рабочая сводная матрица состояния проекта. Оригинал ТЗ v2.0 опубликован в [docs/PROJECT_SPEC_v2.0.md](PROJECT_SPEC_v2.0.md) (SHA-256: `078d6cabea85da3817612365d15774c20cbfbe835905fceb9d4e0b765c798840`). Все критерии раздела 23 вынесены в отдельную [приёмочную матрицу первой фазы](phase1-acceptance-matrix.md). Эта сводная матрица не заменяет её.

Проверенная ветка: `development`. Актуальный HEAD фиксируется в GitHub после документационного коммита.

Статусы: `not_started`, `partially_implemented`, `implemented`, `tested`, `audit_required`, `audited`, `blocked`.

## Связанные документы

- [Приёмочная матрица первой фазы по исходному ТЗ v2.0](phase1-acceptance-matrix.md) — построчная проверка всех критериев раздела 23.
- [Исходный документ ТЗ v2.0](PROJECT_SPEC_v2.0.md) — опубликован в репозитории дословно; SHA-256 указан выше.
- [GE-014 — отчёт аудита эффективных прав Supabase](../reports/latest-opencode-report.md) — выводы, миграция 0009 и runtime evidence.

## Сводка

| Область | Статус | Доказательства / замечания | Следующий шаг |
|---|---|---|---|
| Сохранение исходного ТЗ v2.0 | `tested` | Оригинал `docs/PROJECT_SPEC_v2.0.md` присутствует в `development`; SHA-256 совпадает с контрольной копией | Сохранять оригинал без замены пересказом |
| Legacy v1 | `audit_required` | Каталог `legacy/` и отчёты GE-001/GE-002; отчёты заявляют 126/126 тестов, но текущий прогон здесь не выполнялся | Независимо сверить файлы и регрессионные тесты |
| Структура репозитория | `partially_implemented` | `legacy/`, `supabase/`, `docs/`, `reports/` существуют; приложение v2 и CI в проверенном контексте не подтверждены | Повторно проверить дерево и завершить структуру по фактической необходимости |
| Архитектура и ADR | `audit_required` | `docs/architecture/`, `docs/adr/`; API и тестовая стратегия имеют статус draft | Сопоставить документы с полным ТЗ и фактическим кодом |
| PostgreSQL schema | `tested` | Миграции 0001–0009 применены к локальной Supabase DB; GE-014 read-only privilege audit прошёл; полный `supabase/tests/run-tests.ps1` после 0009 завершился `All database tests passed.` на отдельной тестовой БД | Повторить критические GE-013 JWT/RPC сценарии после 0009 |
| SQL-функции и RPC | `partially_implemented` | GE-010/GE-011 SQL suite ранее проходил; GE-014 подтвердил EXECUTE allowlists по каталогам. Повторные функциональные JWT/RPC тесты после 0009 ещё не выполнены | Повторить критические GE-013 JWT/RPC сценарии |
| RLS и права | `partially_implemented` | GE-014 PASS: эффективные grants, default privileges, RLS enabled, column allowlists и SECURITY DEFINER/search_path проверены на локальной БД. Полная JWT/RLS матрица не проверена | Повторить GE-013 JWT сценарии и расширить permission matrix |
| Supabase CLI / локальный стек | `tested` | Локальный stack запущен; проект Not linked; локальные URL подтверждены; миграция 0009 применена к 127.0.0.1:54322 | Сохранить воспроизводимость запуска; remote/production не проверялись |
| Supabase Auth | `tested` | Два временных signup, создание профилей, login B, current user A/B, refresh B, logout B и отказ после logout подтверждены в GE-013; повтор после 0009 ещё не выполнялся | Повторить signup/profile trigger и критические session сценарии после изменения ACL |
| PostgREST | `partially_implemented` | Root OpenAPI HTTP 200; anon read profiles отклонён ожидаемой permission error. Это только smoke subset | Проверить весь REST surface, anon RPC, внутренние функции и чувствительные поля |
| Storage / Realtime / Edge Functions | `not_started` | В конфигурации Storage и Realtime отключены; Edge Functions отсутствуют | Реализовывать только в соответствии с полным ТЗ и потребностями MVP |
| Функции кампаний и участников | `partially_implemented` | SQL/RPC заготовки есть; GE-013 проверил отдельные сценарии; повтор после 0009 ещё не выполнен; приложения нет | Повторить campaign RPC и player-denial сценарии через JWT |
| Приглашения | `partially_implemented` | SQL lifecycle и отдельные GE-013 сценарии подтверждены до 0009; rate limiting/защита от перебора не подтверждены | Повторить redemption и token_hash exposure checks; проверить rate limiting |
| UI v2 | `not_started` | UI v2 не проверялся; приложение в проверенном дереве не подтверждено | Создать приложение после закрепления проверенного API/Auth контракта |
| Будущие игровые модули | `not_started` | Есть архитектурные заметки о будущих сущностях; игровая реализация не входит в ближайший этап | Сохранить модульные границы, не начинать преждевременно |
| CI | `not_started` | Workflow CI не подтверждён | Добавить CI на воспроизводимом локальном/контейнерном тестовом стеке |
| Self-hosting / backup / restore | `partially_implemented` | Локальный Supabase запускается; полноценное чистое self-hosted развёртывание и backup/restore не проверены | Подготовить и проверить чистое развёртывание и восстановление |
| Документация и отчётность | `tested` | GE-014 runtime result обновлён по предоставленному пользователем выводу; ограничения и следующие проверки перечислены | Поддерживать единый актуальный отчёт |

## Первичные замечания проверки

1. README ранее содержал устаревший статус этапов и неверно относил интерфейс к этапу 2; исправление было отражено в истории Git.
2. Инструкции AGENTS.md разрешают обычные commit/push в `development`; `main` остаётся стабильной веткой.
3. GE-014 выявила, что default table ACL роли `postgres` в схеме `public` выдавали все табличные права ролям `anon` и `authenticated`.
4. Append-only миграция 0009 отозвала широкие default/table grants и восстановила ожидаемые узкие table/column grants. Пользователь применил миграцию к локальному Supabase PostgreSQL на порту 54322.
5. Обновлённый read-only audit GE-014 завершился всеми PASS, включая проверку RLS, client table ACL, default privileges, column allowlists, token_hash и SECURITY DEFINER/search_path.
6. GE-014 PASS относится к privilege audit. Полный SQL regression suite и повторные JWT/RLS проверки после 0009 ещё не выполнены.
7. Статус `audited` не присваивался; независимый security audit не выполнен.
8. GE-013 подтвердил только перечисленные HTTP-сценарии. Полный набор RLS/RPC не выполнен.
9. GE-012 отмечен ранее как успешный по сообщённой пользователем итоговой строке runner; полный лог не сохранён.

## Очередь работ

1. Повторить критические GE-013 JWT-сценарии: signup/profile trigger, campaign RPC, invitation redemption, profile/campaign/settings reads and updates, отказ запрещённых действий.
3. Завершить оставшиеся проверки PostgREST: anon business RPC, внутренние app helpers и отсутствие доступа к `token_hash`.
4. Дополнить RLS матрицу для settings, audit log и owner/GM/player полномочий.
5. Проверить rate limiting и защиту приглашений от перебора.
6. Закрепить API/Auth контракт и реализовать frontend v2.
7. Добавить CI на воспроизводимом локальном/контейнерном тестовом стеке.
8. Подготовить и проверить self-hosting, backup и restore.
9. Провести финальную сверку с полным ТЗ и независимый аудит.

## Ограничения текущей проверки

- GE-014 миграция и read-only audit выполнены на локальном Supabase пользователем; ассистент не запускал команды на локальном компьютере.
- GE-014 audit проверяет эффективные ACL и метаданные безопасности, но не заменяет реальные JWT/RPC/PostgREST тесты.
- Полный SQL regression suite после 0009: PASS (`All database tests passed.`). Повторные JWT/RLS сценарии после 0009 ещё не запускались.
- Remote/production Supabase, browser/UI, Storage, Realtime, production load и независимый аудит не проверялись.
- Оригинал ТЗ v2.0 остаётся первичным источником требований.
