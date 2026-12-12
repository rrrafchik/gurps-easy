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


---

# GE-013 — Runtime-проверки Supabase Auth, PostgREST, RLS и матрицы ролей

| Поле | Значение |
|---|---|
| ID задачи | `GE-013` |
| Дата runtime-проверок | 2026-12-12 |
| Ветка | `development` |
| Локальная среда | Supabase local, API `127.0.0.1:54321`, PostgreSQL `127.0.0.1:54322` |
| Статус | `PASS WITH SCOPE LIMITATIONS — согласованные GE-013 runtime-сценарии подтверждены; полный security audit не заявляется` |
| Исполнитель runtime-команд | Пользователь; выводы переданы в чат |
| Независимый аудит | NOT RUN |

## 1. Резюме

Пользователь выполнил серию HTTP-проверок локального Supabase через PowerShell и JWT двух тестовых аккаунтов A2 (owner) и B2 (player/временно GM). Проверки включали Auth, создание кампании, изоляцию до вступления, приглашение и вступление, ограничения player, отдельные полномочия GM, чтение audit log и редактирование кампании/настроек.

Проверки проводились после применения миграции `0009_privilege_hardening.sql` к локальному Supabase. Это runtime evidence для перечисленных сценариев, но не полный аудит всей поверхности PostgREST/RLS и не подтверждение production-среды.

## 2. Подтверждённые сценарии

### GE-013.1–.2 — локальный Supabase и миграции

- Локальный Supabase stack запущен.
- Проект не связан с remote Supabase (`Not linked`).
- Миграции 0001–0009 синхронизированы.
- Статус: PASS по предоставленному пользователем состоянию CLI.

### GE-013.3 — PostgREST smoke

- GET `/rest/v1/` без пользовательского JWT вернул HTTP 200.
- GET `/rest/v1/profiles?... ` без JWT вернул HTTP 401 / `42501 permission denied for table profiles`.
- Статус: PASS только для этих smoke-проверок. Полная REST/RPC поверхность не проверена.

### GE-013.4 — Auth

Для тестовых аккаунтов подтверждались signup/login, `/auth/v1/user`, создание собственного профиля, refresh/logout и отказ по отозванной сессии. Для A2/B2 дополнительно подтверждены успешная авторизация и недоступность профиля A2 пользователю B2 до общей кампании.
Статус: PASS для перечисленных сценариев; не считать полным тестированием всех вариантов сессий.

### GE-013.5.1–.2 — создание кампании, изоляция и приглашение

- A2 создал тестовую кампанию через `create_campaign`; членство A2 с ролью owner подтверждено.
- До приглашения B2 не видел кампанию.
- A2 создал приглашение player; B2 погасил его.
- B2 получил активное членство с ролью player и после вступления увидел кампанию.
- Для GE-013.5.2 пользователь сообщил итог `ALL CHECKS PASSED`.
- Статус: PASS для этого сценария.

### GE-013.5.3 — ограничения player

От имени B2 проверены и отклонены:
- изменение title кампании;
- изменение campaign settings;
- повышение собственной роли до GM;
- удаление владельца;
- создание приглашения с ролью GM.

В read-back подтверждено, что защищённые данные/роль владельца не изменились.
Статус: PASS для пяти перечисленных запретов.

### GE-013.5.4 — положительный контроль владельца

Владелец A2 независимо изменил title кампании и `campaign_settings.settings`, восстановил исходные значения после GM-теста и проверил read-back. Дополнительно A2 успешно удалил B2 и повторно создал для него приглашение player в финальном lifecycle-сценарии.
Статус: PASS для проверенных owner-операций.

### GE-013.5.5 — матрица GM

Подтверждены:
- GM может создать приглашение player и отозвать его;
- GM не может создать приглашение GM;
- GM не может вызвать `change_member_role` и `remove_campaign_member` в проверенных сценариях;
- GM не может удалить владельца или самого себя;
- владелец восстановил B2 роль player; активность членства сохранена.

Отказы на некоторых RPC вернули HTTP/PostgreSQL `42501 permission denied for function`, то есть вызов был закрыт EXECUTE-правами. Это подтверждает недоступность endpoint для GM, но не доказывает прохождение внутренней проверки роли в теле функции.
Статус: PASS для перечисленных внешних сценариев с указанным ограничением.

### GE-013.5.6 — возможности GM

Пользователь подтвердил:
- B2 с валидным JWT и ролью GM прочитал 8 строк `audit_log` своей кампании;
- GM изменил title кампании через PATCH; владелец A2 независимым GET подтвердил новое значение;
- GM изменил `campaign_settings.settings`; версия увеличилась с 3 до 4, `updated_by` стал UUID B2;
- владелец A2 независимым GET увидел изменение настроек;
- тестовые значения восстановлены владельцем: исходный title, пустой JSON `settings = {}`, `updated_by` A2;
- версия настроек закономерно осталась 5 после двух изменений (тестовое изменение и восстановление);
- B2 возвращён к роли player; `removed_at` пустой.

Статус: PASS для audit read, campaign edit и settings edit GM.

## 3. Состояние тестовых данных

Тестовая кампания:
- ID: `68555d3c-ef3b-450e-8139-bc9128b60fd8`
- A2: owner.
- B2: восстановлен в player, `removed_at IS NULL`.
- Исходное название восстановлено: `GE013-Test-Campaign-20261212-152215`.
- `campaign_settings.settings = {}`.
- `campaign_settings.version = 5` (не сбрасывать: версия отражает выполненные изменения).
- `campaign_settings.updated_by` указывает на A2.

## 4. Финальные runtime-сценарии: multi-campaign isolation и lifecycle удаления/повторного вступления

### GE-013.6 — изоляция двух кампаний через HTTP/JWT

Пользователь создал вторую временную кампанию от A2 и выполнил запросы от B2, который не состоял в ней. Проверки вернули ноль видимых записей для `campaigns`, `campaign_members`, `campaign_settings` и `audit_log`. Временная кампания после проверки архивирована владельцем.

Статус: PASS для четырёх проверенных таблиц и указанной пары аккаунтов. Это не исчерпывающий тест всех таблиц/API.

### GE-013.7 — удаление участника и повторное вступление

На основной тестовой кампании A2 вызвал `remove_campaign_member` для B2. После удаления запросы B2 вернули ноль записей для:
- `campaigns`;
- `campaign_members`;
- `campaign_settings`;
- `audit_log`.

Затем A2 создал новое приглашение с ролью `player`, B2 успешно вызвал `redeem_campaign_invitation`. После повторного вступления B2 получил:
- видимость кампании: 1 запись;
- видимость собственного членства: 1 запись;
- роль `player`;
- `removed_at` пустой;
- видимость настроек: 1 запись.

Статус: PASS для удаления, потери доступа и восстановления доступа через повторное приглашение. Проверка подтверждает одну видимую активную запись членства для B2; отдельная административная проверка физического количества исторических строк в таблице не проводилась.

## 5. Что остаётся вне согласованного GE-013 runtime scope

| Область | Статус |
|---|---|
| Полная PostgREST REST/RPC поверхность | NOT RUN |
| Rate limiting / защита от перебора приглашений | NOT RUN |
| Remote/production Supabase | NOT RUN |
| Независимый security audit | NOT RUN |
| Production load/performance | NOT RUN |

Существующий `supabase/tests/03_rls.sql` содержит SQL-проверки RLS для outsider/player/GM/owner в рамках фикстуры одной кампании. HTTP-проверки выше расширяют evidence конкретными JWT-сценариями, но не заменяют полный аудит всей поверхности.

## 6. Итоговый статус GE-013

**GE-013: PASS в рамках согласованного набора локальных runtime-проверок.** Подтверждены перечисленные сценарии Auth, campaign lifecycle, ограничения player, отдельные полномочия GM, owner operations, multi-campaign isolation и удаление/повторное вступление участника. Это не означает полного покрытия всех PostgREST/RPC endpoint, production-проверки или независимого security audit. Статус `audited` не присваивать.

