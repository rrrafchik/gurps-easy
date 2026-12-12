# GE-014 — Исправление эффективных прав Supabase и read-only аудит

| Поле | Значение |
|---|---|
| ID задачи | `GE-014` |
| Название | Аудит и минимизация эффективных ACL для anon/authenticated |
| Дата подготовки | 2026-12-12 |
| Ветка | `development` |
| Исходный HEAD | `940c4f593ec56486568bf5b8405cc946f9f167c9` |
| Статус | `implementation-published / runtime-pending` |
| Предыдущий runtime результат | FAIL: `authenticated` имел избыточный DELETE на `public.profiles` |
| Новая миграция | `supabase/migrations/0009_privilege_hardening.sql` |
| Обновлённый аудит | `supabase/tests/ge014_effective_privileges.sql` |
| Локальное применение | NOT RUN — требуется действие пользователя |
| Независимый аудит | NOT RUN |

## 1. Резюме

Первый запуск GE-014 на локальном Supabase прошёл проверки ролей, схем, EXECUTE grants и service_role, но остановился на проверке `public.profiles`:

```text
ERROR: GE-014 FAIL: authenticated has table DELETE on public.profiles
```

Последующая read-only диагностика ACL установила, что избыточные права присутствовали не только на profiles, но на всех восьми таблицах приложения. Табличные ACL содержали широкие разрешения для `authenticated`; для большинства таблиц также присутствовал широкий INSERT.

Отдельная проверка `pg_default_acl` показала источник: для таблиц, создаваемых ролью `postgres` в схеме `public`, default privileges выдавали все табличные права ролям `anon` и `authenticated`. Это согласуется с фактическими ACL таблиц. Членство ролей не было источником: права были выданы непосредственно ролям в ACL.

## 2. Изменения

### `supabase/migrations/0009_privilege_hardening.sql`

Новая append-only миграция:

1. Отзывает все default table privileges у `anon` и `authenticated` для будущих таблиц, создаваемых ролью `postgres` в `public`.
2. Отзывает широкие table-level privileges у `anon` и `authenticated` на восьми таблицах приложения.
3. Восстанавливает предусмотренные grants:
   - SELECT на profiles, campaigns, campaign_members, permissions, role_permissions, campaign_settings и audit_log;
   - ограниченный INSERT/UPDATE на разрешённые колонки profiles;
   - ограниченный UPDATE колонок title/summary/description таблицы campaigns;
   - UPDATE только колонки settings в campaign_settings;
   - ограниченный SELECT allowlist колонок campaign_invitations без token_hash.
4. Не меняет grants `service_role`.
5. Не меняет default privileges и таблицы схем storage или других системных схем Supabase.
6. Не меняет данные, функции, RLS policies или историю предыдущих миграций.

Миграция намеренно не расширяет table-level INSERT/UPDATE. Запись должна использовать разрешённые column grants либо предусмотренные RPC; RLS остаётся дополнительным уровнем контроля.

### `supabase/tests/ge014_effective_privileges.sql`

Усилен read-only audit:

- проверяет отсутствие у anon любых table-level privileges на восьми таблицах;
- проверяет отсутствие у authenticated широких INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN;
- проверяет ожидаемый table-level SELECT и отсутствие широкого SELECT на invitations;
- проверяет отсутствие client grants в default table ACL роли postgres для global/public scope;
- проверяет полные allowlists колонок INSERT/UPDATE для profiles, UPDATE для campaigns/settings и SELECT для invitations;
- сохраняет прежние проверки RLS, RPC allowlists, service_role, token_hash и SECURITY DEFINER/search_path.

Скрипт остаётся read-only: `BEGIN READ ONLY` и `ROLLBACK`.

## 3. Изменённые файлы

- `supabase/migrations/0009_privilege_hardening.sql` — новая миграция.
- `supabase/tests/ge014_effective_privileges.sql` — усиленный read-only аудит.
- `docs/project-status.md` — актуализированы статусы и очередь работ.
- `reports/latest-opencode-report.md` — этот полный отчёт.

## 4. Результаты проверок

| Проверка | Результат |
|---|---|
| Исходный GE-014 до исправления | FAIL, избыточный DELETE на profiles |
| ACL всех восьми таблиц | Избыточные client table grants подтверждены |
| Default ACL postgres/public | Широкие default table grants anon/authenticated подтверждены |
| Источник через членство ролей | Не подтверждён; ACL выданы напрямую |
| SQL-миграция 0009 | Подготовлена и опубликована; runtime не применялась |
| Обновлённый GE-014 audit | Подготовлен; runtime после 0009 не запускался |
| SQL regression suite | NOT RUN после 0009 |
| JWT/PostgREST regressions | NOT RUN после 0009 |
| Remote/production Supabase | NOT RUN |
| Независимый security audit | NOT RUN |

Нельзя считать GE-014 пройденной до применения 0009 и полного успешного выполнения обновлённого read-only audit.

## 5. Команды для локальной проверки

В PowerShell из `R:\vibecode\project\gurps-easy`:

```powershell
git pull --ff-only origin development
if ($LASTEXITCODE -ne 0) { throw "Не удалось обновить development" }

supabase migration up
if ($LASTEXITCODE -ne 0) { throw "Не удалось применить ожидающие миграции" }

$psql = "$env:LOCALAPPDATA\gurps-easy-dev\pgsql\bin\psql.exe"
if (!(Test-Path $psql)) { throw "Не найден psql: $psql" }

$env:PGPASSWORD = "postgres"
try {
    & $psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 54322 -U postgres -d postgres -f ".\supabase\tests\ge014_effective_privileges.sql"
    $result = $LASTEXITCODE
}
finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
if ($result -ne 0) { throw "GE-014 audit завершился ошибкой" }
```

Ожидаемая итоговая строка:

```text
GE-014 RESULT: ALL READ-ONLY PRIVILEGE CHECKS PASSED
```

После GE-014 необходимо выполнить SQL regression suite и повторить критические GE-013 JWT-сценарии. Если миграция 0009 применена, не выполнять reset и не удалять volumes.

## 6. Ограничения и риски

- Автор миграции и audit не запускал локальные команды; runtime-подтверждение зависит от пользователя.
- Поведение сохранения ранее выданных column-level grants после REVOKE table-level privileges должно быть подтверждено реальным запуском на локальном PostgreSQL 17.12. Audit проверяет ожидаемые column allowlists.
- Default privileges очищаются для роли `postgres` в `public`, поскольку именно этот владелец создаёт application tables текущими миграциями. ACL других владельцев и системных схем не меняются.
- GE-014 audit проверяет каталог/ACL, но не заменяет JWT-тесты фактических запросов и RLS.
- `audited` не присваивается.

## 7. Публикация

- Репозиторий: `rrrafchik/gurps-easy`.
- Ветка: `development`.
- Исходный HEAD перед изменениями: `940c4f593ec56486568bf5b8405cc946f9f167c9`.
- `main` не изменяется.
- Force push и переписывание истории не используются.
- Commit SHA, содержащий миграцию 0009, обновлённый audit и статус проекта: `dedb77d69bee4a8fb80fcc411fa034f8cbc55a38`.

**Итог:** исправление подготовлено и опубликовано в development. Локальная база не изменялась. GE-014 остаётся runtime-pending до применения миграции 0009 и успешного полного аудита.
