# GE-014 — Исправление эффективных прав Supabase и read-only аудит

| Поле | Значение |
|---|---|
| ID задачи | `GE-014` |
| Название | Аудит и минимизация эффективных ACL для anon/authenticated |
| Дата | 2026-12-12 |
| Ветка | `development` |
| Исходный HEAD перед изменениями | `940c4f593ec56486568bf5b8405cc946f9f167c9` |
| Коммит миграции и теста | `dedb77d69bee4a8fb80fcc411fa034f8cbc55a38` |
| Статус | `PASS — migration applied; all GE-014 read-only privilege checks passed` |
| Локальная среда | Supabase PostgreSQL на `127.0.0.1:54322` |
| Независимый аудит | NOT RUN |

## 1. Резюме

Первый запуск GE-014 выявил избыточный эффективный DELETE grant у `authenticated` на `public.profiles`. Дополнительная read-only диагностика установила, что широкие table ACL присутствовали на всех восьми таблицах приложения. Источник — default table privileges роли `postgres` в схеме `public`, выдававшие широкие права `anon` и `authenticated`.

Подготовлена append-only миграция `0009_privilege_hardening.sql`, которая очищает избыточные client table grants, восстанавливает необходимые table/column grants и отзывает широкие default table privileges для будущих таблиц роли `postgres` в `public`.

Пользователь подтвердил применение миграции и успешный запуск обновлённого GE-014 read-only audit. Все десять проверочных групп завершились PASS; финальная строка:

```text
GE-014 RESULT: ALL READ-ONLY PRIVILEGE CHECKS PASSED
```

**GE-014 read-only privilege audit: PASS.** Это не означает, что весь security scope приложения или все JWT/RLS сценарии независимо проверены.

## 2. Изменения

### `supabase/migrations/0009_privilege_hardening.sql`

1. Отзывает все default table privileges у `anon` и `authenticated` для будущих таблиц, создаваемых ролью `postgres` в `public`.
2. Отзывает широкие table-level privileges у `anon` и `authenticated` на восьми таблицах приложения.
3. Восстанавливает предусмотренные grants:
   - SELECT на profiles, campaigns, campaign_members, permissions, role_permissions, campaign_settings и audit_log;
   - ограниченный INSERT/UPDATE на разрешённые колонки profiles;
   - ограниченный UPDATE колонок title/summary/description таблицы campaigns;
   - UPDATE только колонки settings в campaign_settings;
   - ограниченный SELECT allowlist колонок campaign_invitations без token_hash.
4. Не меняет grants `service_role`.
5. Не меняет default privileges и таблицы системных схем Supabase.
6. Не меняет данные, функции, RLS policies или историю предыдущих миграций.

### `supabase/tests/ge014_effective_privileges.sql`

Read-only audit проверяет:
- наличие ожидаемых Supabase ролей;
- schema USAGE/CREATE;
- EXECUTE allowlists для anon/authenticated и доступ service_role;
- RLS на восьми таблицах;
- отсутствие client table-level grants сверх согласованного контракта;
- отсутствие широких default table privileges;
- точные column allowlists для profiles, campaigns, campaign_settings и campaign_invitations;
- недоступность token_hash;
- SECURITY DEFINER owners и пустой search_path.

Скрипт использует `BEGIN READ ONLY` и `ROLLBACK`; он не изменяет объекты или данные.

## 3. Изменённые файлы

- `supabase/migrations/0009_privilege_hardening.sql`
- `supabase/tests/ge014_effective_privileges.sql`
- `docs/project-status.md`
- `reports/latest-opencode-report.md`

## 4. Подтверждённые локальные проверки

Пользователь предоставил следующий вывод.

### Применение миграции

Команда:

```powershell
supabase migration up
```

Результат:

```text
Target: local stack (127.0.0.1:54322)
Applying migration 0009_privilege_hardening.sql...
Local database is up to date.
```

### Read-only audit

Запуск через psql 16.10 к локальному Supabase PostgreSQL на порту 54322 завершился кодом возврата 0. Все проверки прошли:

| Проверка | Результат |
|---|---|
| Supabase roles exist | PASS |
| Schema USAGE/CREATE | PASS |
| anon EXECUTE на public/app | PASS — отсутствует |
| authenticated public RPC allowlist | PASS |
| authenticated app wrapper allowlist | PASS |
| service_role BYPASSRLS и EXECUTE | PASS |
| RLS и table-level ACL восьми таблиц | PASS |
| Default table privileges postgres/public | PASS |
| Sensitive fields и column allowlists | PASS |
| SECURITY DEFINER owner/search_path | PASS |
| Итоговая строка GE-014 | PASS |

Финальный вывод пользователя:

```text
NOTICE: GE-014 RESULT: ALL READ-ONLY PRIVILEGE CHECKS PASSED
DO
ROLLBACK
```

Это подтверждает, что миграция применилась, а новый аудит увидел ожидаемые эффективные права в локальной БД.

## 5. Проверки, которые ещё не выполнены

| Проверка | Статус |
|---|---|
| Миграция 0009 на локальном Supabase | PASS |
| GE-014 read-only privilege audit | PASS |
| Полный SQL regression suite после 0009 | PASS — `All database tests passed.` |
| Повтор критических GE-013 JWT-сценариев после 0009 | NOT RUN |
| Полная PostgREST проверка | NOT RUN |
| Remote/production Supabase | NOT RUN |
| Независимый security audit | NOT RUN |

SQL regression suite после 0009 успешно завершён на отдельном PostgreSQL 16.10 (`127.0.0.1:55432`, тестовая БД `gurps_easy_test`). Следующий шаг — повторить критические Auth/RPC/RLS сценарии GE-013 через JWT на локальном Supabase (`127.0.0.1:54322`).

### Полный SQL regression suite после 0009

Первоначальная попытка запуска не дошла до тестов: отдельный PostgreSQL на порту 55432 был остановлен (Connection refused). Каталог данных не изменялся. Пользователь штатно запустил сервер командой dev-db.ps1 start; статус подтвердил Server is running, а подключение psql вернуло PostgreSQL 16.10.

Повторный запуск:

```powershell
.\supabase\tests\run-tests.ps1
```

Подтверждённый пользователем результат:

```text
All database tests passed.
```

**Полный SQL regression suite после применения миграции 0009: PASS.** Runner использовал отдельную тестовую БД gurps_easy_test на порту 55432; это не локальная Supabase DB на 54322 и не защищённая gurps_easy_dev. Успех подтверждает прохождение набора SQL-тестов runner, но не заменяет JWT/RLS/PostgREST проверки через HTTP.

## 6. Ограничения

- Runtime evidence получено от пользователя; ассистент не запускал команды на локальном компьютере.
- GE-014 проверяет эффективные права и свойства функций по системным каталогам. Он не заменяет проверки реальных HTTP-запросов с JWT.
- GE-013 подтверждает только ранее перечисленные сценарии; повтор после миграции 0009 ещё не выполнен.
- Статус `audited` не присваивается: независимый аудит не проводился.
- Remote/production Supabase не затрагивался.

## 7. Публикация

- Репозиторий: `rrrafchik/gurps-easy`.
- Ветка: `development`.
- Исходный HEAD: `940c4f593ec56486568bf5b8405cc946f9f167c9`.
- Коммит с миграцией и audit: `dedb77d69bee4a8fb80fcc411fa034f8cbc55a38`.
- Предыдущий HEAD до обновления runtime evidence: `41593aa9ccde22ecc5af0461f8a8b0ac29319e25`.
- `main` не изменялась.
- Force push и переписывание истории не использовались.

**Итог GE-014: PASS для read-only privilege audit на локальном Supabase после применения миграции 0009. Повторные JWT/RLS проверки остаются следующим отдельным шагом.**
