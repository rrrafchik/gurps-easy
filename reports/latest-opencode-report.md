# GE-008 — Runtime-проверка PostgreSQL и SQL-безопасности после миграции 0006

| Поле | Значение |
|---|---|
| ID задачи | `GE-008` |
| Название | Независимая runtime-проверка PostgreSQL/SQL-слоя и генератора приглашений |
| Дата | 2026-12-11 |
| Исполнитель | OpenCode |
| Статус | `runtime_verification_completed`, `no_code_changes` |
| Ветка | `development` |
| HEAD при старте работ | `8a40962cb89bd5a8a51f71e8674698811a217184` |
| Синхронизация | fast-forward `8a40962..22c9aa8` (18 коммитов), без force push |
| Проверенное состояние (код/миграции) | `22c9aa81778138bc5a7f539d94313f0d5466e857` |
| Изменённые файлы | только `reports/latest-opencode-report.md` |
| Изменения кода, миграций, тестов, конфигурации | отсутствуют |
| Публикация отчёта | коммит `981bae42f86853e0ec09d92daca658600f5fc980`; push в `origin/development` подтверждён |

## Краткое резюме

- Проверено актуальное состояние `development` после серии коммитов GE-008, включая append-only миграцию `0006_security_hardening.sql` и регрессионный тест `04_security_hardening.sql`.
- Полный SQL-suite прошёл: миграции `0001`–`0006`, тесты `01_schema.sql`, `02_functions.sql`, `03_rls.sql`, `04_security_hardening.sql`; итог `All database tests passed.`, exit code `0`; 136 проверок (92 `assert` + 44 `assert_raises`).
- Конкурентные тесты прошли: 43 проверки `ok`, 0 `FAIL`, итог `All concurrency tests passed.`, exit code `0`.
- Прямой эскалации привилегий не обнаружено. `anon` не имеет прав на таблицы, последовательности и функции приложения. `authenticated` имеет `EXECUTE` только на 8 контрактных RPC и 3 безопасные обёртки `app.*`; внутренние `app.is_campaign_member` и `app.has_campaign_permission` недоступны.
- `SECURITY DEFINER` — 14 функций, все принадлежат `postgres`, все имеют `search_path = ''`, динамического SQL нет, ссылки на объекты квалифицированы.
- Генератор приглашений исправлен: rejection sampling по байтам `0..239`, modulo bias отсутствует, длина всегда 10 символов. Энтропия кода остаётся ≈49.07 бита из-за длины и алфавита.
- Открытые риски: несолёный SHA-256 без pepper при утечке БД, отсутствие повтора при коллизии `token_hash`, два информационных оракула (`remove_campaign_member`, `revoke_campaign_invitation`), клиентская запись `campaign_settings.updated_by` и `profiles.created_at/updated_at`, отсутствие rate limiting для погашения приглашений.
- Supabase CLI и Docker не установлены; проверка на реальном Supabase stack (PostgREST, GoTrue, JWT, default privileges) не выполнялась. Это зафиксировано как ограничение/блокер, а не обойдено.

## 1. Git-состояние и синхронизация

На старте работ:

```text
branch: development
HEAD:   8a40962cb89bd5a8a51f71e8674698811a217184
status: в индексе находился незакоммиченный отчёт предыдущей версии
```

Выполнено:

```powershell
git fetch origin
git merge --ff-only origin/development
git rev-parse HEAD
git status --short
```

Результат:

- `origin/development` был на `22c9aa81778138bc5a7f539d94313f0d5466e857`.
- Локальная ветка отставала на 18 коммитов; выполнен только fast-forward.
- После синхронизации `HEAD = origin/development = 22c9aa8`.
- Рабочее дерево после синхронизации чистое.
- Незакоммиченный отчёт предыдущей версии заменён этим отчётом; в Git он не попадал, дублирования нет.
- `main` не изменялся; force push, rebase и удаление веток не выполнялись.

Проверенное состояние кода: `22c9aa81778138bc5a7f539d94313f0d5466e857`.

Ключевые коммиты, вошедшие в проверенное состояние:

- `df056de` — `security: harden invitation generator and RPC grants`;
- `a4691ca` — `test: assert complete RPC allowlist`;
- `22c9aa8` — `docs: record GE-008 hardening implementation`.

Статический аудит другого канала находится в `reports/audits/GE-008-audit.md`; он не является независимым подтверждением runtime-результатов.

## 2. Окружение и инструменты

| Инструмент | Версия / состояние |
|---|---|
| PostgreSQL server | `PostgreSQL 16.10, compiled by Visual C++ build 1944, 64-bit` |
| `psql` | `psql (PostgreSQL) 16.10` |
| Git | `git version 2.56.1.windows.2` |
| PowerShell | `5.1.19041.2673` |
| Node.js | `v26.14.0` (не зависимость проекта) |
| Supabase CLI | не установлен: `supabase: NOT FOUND` |
| Docker | не установлен: `docker: NOT FOUND` |

Локальный кластер:

- Запускался штатным скриптом `scripts/dev-db.ps1`.
- Рабочая база `gurps_easy_dev` не использовалась и не изменялась.
- Тестовые базы создавались только штатными скриптами с защитой `Assert-SafeTestDatabase`:
  - `gurps_easy_test_ge008` — основной прогон;
  - `gurps_easy_test_ge008_conc` — конкурентные проверки.

Отклонение окружения:

- Порт по умолчанию `127.0.0.1:55432` в этой сессии был недоступен: PostgreSQL получал `could not bind IPv4 address "127.0.0.1": Permission denied`. Порт был занят чужим процессом (`avp.exe`, established-соединение с внешним адресом).
- Чтобы не трогать чужой процесс и не менять конфигурацию кластера, сервер запущен на `::1:55436` с тем же каталогом данных. Тесты запускались с `-PgHost '::1' -Port 55436`.
- Это отклонение от штатного порта, а не изменение проекта. После проверки сервер остановлен.

Конфигурация PostgREST (`supabase/config.toml`):

```toml
[api]
schemas = ["public"]
extra_search_path = ["public", "extensions"]
max_rows = 1000
```

Схема `app` не публикуется через PostgREST. Реальный PostgREST в этой проверке не запускался; вывод сделан по конфигурации.

## 3. Запуск тестов

### 3.1. Основной SQL-suite

Команда:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "supabase\tests\run-tests.ps1" `
  -Database gurps_easy_test_ge008 -PgHost '::1' -Port 55436
```

Скрипт:

1. Проверяет имя тестовой БД через `Assert-SafeTestDatabase`.
2. Пересоздаёт только `gurps_easy_test_ge008`.
3. Применяет `supabase/tests/bootstrap.sql`.
4. Применяет миграции `0001_init.sql` … `0006_security_hardening.sql` по порядку.
5. Выполняет `01_schema.sql`, `02_functions.sql`, `03_rls.sql`, `04_security_hardening.sql` с `ON_ERROR_STOP=1`.

Фактический результат:

```text
== Prepare test database: gurps_easy_test_ge008 ==
== Supabase compatibility shim ==
== Migrations ==
   0001_init.sql
   0002_functions.sql
   0003_rls.sql
   0004_seed_permissions.sql
   0005_harden_rpc.sql
   0006_security_hardening.sql
== Tests ==
   01_schema.sql
   02_functions.sql
   03_rls.sql
   04_security_hardening.sql
...
All database tests passed.
RUN_EXIT=0
```

Количество проверок:

| Файл | `assert(...)` | `assert_raises(...)` | Итог |
|---|---:|---:|---|
| `01_schema.sql` | 10 | 5 | пройден |
| `02_functions.sql` | 34 | 25 | пройден |
| `03_rls.sql` | 31 | 14 | пройден |
| `04_security_hardening.sql` | 17 | 0 | пройден |
| **Всего** | **92** | **44** | **136 проверок, все пройдены** |

Примечание: PowerShell печатает stderr от psql как `NativeCommandError` (например, штатный `NOTICE: database ... does not exist, skipping`). Это не ошибка теста: скрипт завершился с кодом `0` и напечатал итоговую строку успеха.

### 3.2. Конкурентные тесты

Команда:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "supabase\tests\concurrency.ps1" `
  -Database gurps_easy_test_ge008_conc -PgHost '::1' -Port 55436
```

Результат:

```text
All concurrency tests passed.
CONC_EXIT=0
ok: 43
FAIL: 0
```

Сценарии: `max_uses = 1` и `max_uses = 2`; погашение и отзыв одновременно; погашение и архивирование; повторное погашение тем же пользователем; повышение/удаление участника в двух порядках; встречная передача владения; просроченный и отозванный код.

### 3.3. Что именно проверяет `04_security_hardening.sql`

- алфавит ровно 30 символов;
- 1000 генераций: длина 10 и только разрешённые символы;
- `anon` не имеет `EXECUTE` ни на одну функцию `public`;
- `authenticated` имеет `EXECUTE` только на allowlist бизнес-RPC;
- `authenticated` не может вызывать `generate_invitation_code`, `hash_invitation_code`;
- `authenticated` не может вызывать `app.is_campaign_member`, `app.has_campaign_permission`;
- клиентские роли не могут создавать объекты в `public` и `app`;
- все `SECURITY DEFINER` в `public`/`app` имеют пустой `search_path`.

## 4. Фактические права PostgreSQL

Проверка выполнялась через системные каталоги и `has_*_privilege`, а не по тексту `GRANT/REVOKE`.

### 4.1. Роли

| Роль | `rolcanlogin` | `rolsuper` | `rolbypassrls` |
|---|---|---|---|
| `anon` | f | f | f |
| `authenticated` | f | f | f |
| `service_role` | f | f | **t** |
| `postgres` | t | t | t |

### 4.2. Схемы

| Схема | Владелец | `anon` USAGE | `anon` CREATE | `authenticated` USAGE | `authenticated` CREATE | `service_role` USAGE | `service_role` CREATE |
|---|---|---|---|---|---|---|---|
| `public` | `pg_database_owner` | t | f | t | f | t | f |
| `app` | `postgres` | f | f | t | f | t | f |
| `auth` | `postgres` | t | f | t | f | t | f |
| `tests` | `postgres` | t | f | t | f | t | f |

`anon` не имеет `USAGE` на `app`; `authenticated` не может создавать объекты ни в `public`, ни в `app`.

### 4.3. Таблицы и последовательности

Все 8 таблиц `public` имеют `relrowsecurity = t`; `FORCE ROW LEVEL SECURITY` выключен; владелец — `postgres`.

| Таблица | RLS | `anon` | `authenticated` | `service_role` |
|---|---|---|---|---|
| `audit_log` | t | нет прав | SELECT (колонки) | ALL |
| `campaign_invitations` | t | нет прав | SELECT только по 9 колонкам, без `token_hash` | ALL |
| `campaign_members` | t | нет прав | SELECT (колонки) | ALL |
| `campaign_settings` | t | нет прав | SELECT; column-UPDATE (`settings`, `updated_by`) | ALL |
| `campaigns` | t | нет прав | SELECT; column-UPDATE (`title`, `summary`, `description`) | ALL |
| `permissions` | t | нет прав | SELECT (колонки) | ALL |
| `profiles` | t | нет прав | SELECT; table-INSERT; column-UPDATE (`display_name`, `locale`, `avatar_path`) | ALL |
| `role_permissions` | t | нет прав | SELECT (колонки) | ALL |
| `audit_log_id_seq` | — | нет прав | нет прав | USAGE, SELECT |

Важно: `has_table_privilege('authenticated','campaign_invitations','select') = false`, потому что SELECT выдан не на таблицу, а на колонки. Фактический доступ к разрешённым колонкам есть; `token_hash` в список не входит.

Проверено эмпирически от `authenticated`:

```text
select token_hash from public.campaign_invitations limit 1;
-> 42501 permission denied for table campaign_invitations
```

`authenticated` не имеет INSERT/UPDATE/DELETE на `campaign_invitations`, `campaign_members`, `audit_log`; запись идёт только через `SECURITY DEFINER`-функции. У `anon` прав на таблицы и последовательности нет.

Дополнительно: `profiles` имеет table-level INSERT, то есть клиент может задать все колонки, включая `created_at` и `updated_at`. `campaign_settings.updated_by` входит в column-UPDATE grant.

### 4.4. Функции

В схемах `public` и `app` — 21 функция: 16 в `public`, 5 в `app`. `SECURITY DEFINER` — 14.

Эффективные права `EXECUTE`:

- `PUBLIC` — `EXECUTE` нет ни на одну функцию (проверено через `aclexplode`, 0 строк).
- `anon` — `EXECUTE` нет ни на одну функцию.
- `authenticated` — 11 функций:
  - 8 бизнес-RPC: `create_campaign`, `archive_campaign`, `create_campaign_invitation`, `revoke_campaign_invitation`, `redeem_campaign_invitation`, `change_member_role`, `remove_campaign_member`, `transfer_campaign_ownership`;
  - 3 обёртки: `app.is_member`, `app.has_permission`, `app.shares_campaign_with`.
- `service_role` — `EXECUTE` на все функции `public` и `app`.

Недоступны `authenticated`:

- `app.is_campaign_member(uuid, uuid)` — `42501`;
- `app.has_campaign_permission(uuid, uuid, text)` — `42501`;
- `public.generate_invitation_code()` — `42501`;
- `public.hash_invitation_code(text)` — `42501`;
- `public.handle_new_user()` — `42501`;
- триггерные/служебные `set_updated_at`, `bump_campaign_settings_version`, `guard_campaign_owner*` — `42501`.

Фактические клиентские проверки:

| Проверка | Результат |
|---|---|
| `anon` → `public.create_campaign(...)` | `42501 permission denied for function create_campaign` |
| `anon` → `SELECT public.campaigns` | `42501 permission denied for table campaigns` |
| `anon` → `app.is_member(...)` | `42501 permission denied for schema app` |
| `authenticated` → `public.generate_invitation_code()` | `42501 permission denied for function generate_invitation_code` |
| `authenticated` → `public.hash_invitation_code('ABC')` | `42501 permission denied for function hash_invitation_code` |
| `authenticated` → `app.is_campaign_member(...)` | `42501 permission denied for function is_campaign_member` |
| `authenticated` → `SELECT token_hash` | `42501 permission denied for table campaign_invitations` |
| `authenticated` → `create_campaign_invitation(..., max_uses = 0)` | `23514` (check constraint) |
| `authenticated` → `create_campaign_invitation(..., max_uses = 1001)` | `23514` (check constraint) |
| `authenticated` → `create_campaign_invitation(..., interval '-1 day')` | `23514` (expires_at > created_at) |
| `service_role` → `SELECT public.campaigns` | разрешено |

### 4.5. RLS-политики

12 политик, все `TO authenticated`:

| Таблица | Политики | Предикат |
|---|---|---|
| `profiles` | `profiles_select`, `profiles_insert`, `profiles_update` | своя строка или общая кампания; INSERT/UPDATE только `id = auth.uid()` |
| `campaigns` | `campaigns_select`, `campaigns_update` | `app.is_member(id)`; UPDATE — `app.has_permission(id, 'campaign.edit')` |
| `campaign_members` | `campaign_members_select` | `app.is_member(campaign_id)` |
| `campaign_settings` | `campaign_settings_select`, `campaign_settings_update` | `campaign.view` / `campaign.settings.edit` |
| `campaign_invitations` | `campaign_invitations_select` | `invitation.view` |
| `audit_log` | `audit_log_select` | `audit.view` |
| `permissions` | `permissions_select` | `true` |
| `role_permissions` | `role_permissions_select` | `true` |

`anon` политик не имеет; доступа к таблицам у него тоже нет. `service_role` обходит RLS (`rolbypassrls = t`).

`pg_default_acl` в локальной БД пуст (0 строк): для будущих объектов, созданных вне миграций, эффективные права нужно проверять в целевой среде отдельно.

## 5. SECURITY DEFINER

Полный список — 14 функций. Все принадлежат `postgres`, все имеют `prosecdef = t` и `search_path = ''`.

| Функция | `EXECUTE` | Используемые объекты |
|---|---|---|
| `app.has_campaign_permission(uuid, uuid, text)` | postgres, service_role | `public.campaign_members`, `public.role_permissions` |
| `app.has_permission(uuid, text)` | postgres, authenticated, service_role | `app.has_campaign_permission`, `auth.uid()` |
| `app.is_campaign_member(uuid, uuid)` | postgres, service_role | `public.campaign_members` |
| `app.is_member(uuid)` | postgres, authenticated, service_role | `app.is_campaign_member`, `auth.uid()` |
| `app.shares_campaign_with(uuid)` | postgres, authenticated, service_role | `public.campaign_members`, `auth.uid()` |
| `public.archive_campaign(uuid)` | postgres, authenticated, service_role | `public.campaigns`, `public.audit_log`, `app.has_campaign_permission` |
| `public.change_member_role(uuid, uuid, campaign_role)` | postgres, authenticated, service_role | `public.campaign_members`, `public.audit_log`, `app.has_campaign_permission` |
| `public.create_campaign(text, text, text)` | postgres, authenticated, service_role | `public.campaigns`, `public.campaign_members`, `public.campaign_settings`, `public.audit_log`, `auth.uid()` |
| `public.create_campaign_invitation(uuid, campaign_role, interval, integer)` | postgres, authenticated, service_role | `public.campaigns`, `public.campaign_invitations`, `public.audit_log`, `public.generate_invitation_code`, `public.hash_invitation_code`, `app.has_campaign_permission` |
| `public.handle_new_user()` | postgres, service_role | `public.profiles` (триггер на `auth.users`) |
| `public.redeem_campaign_invitation(text)` | postgres, authenticated, service_role | `public.campaign_invitations`, `public.campaigns`, `public.campaign_members`, `public.audit_log`, `public.hash_invitation_code`, `auth.uid()` |
| `public.remove_campaign_member(uuid, uuid)` | postgres, authenticated, service_role | `public.campaign_members`, `public.audit_log`, `app.has_campaign_permission` |
| `public.revoke_campaign_invitation(uuid)` | postgres, authenticated, service_role | `public.campaign_invitations`, `public.audit_log`, `app.has_campaign_permission` |
| `public.transfer_campaign_ownership(uuid, uuid)` | postgres, authenticated, service_role | `public.campaign_members`, `public.campaigns`, `public.audit_log`, `app.has_campaign_permission` |

`public.handle_new_user()` — триггерная функция (`RETURNS trigger`). Прямой вызов запрещён правилами PostgreSQL.

### 5.1. Риски подмены объектов

- Все 21 функция `public`/`app` имеют `proconfig = {search_path=""}`; у `SECURITY DEFINER` это проверено отдельным запросом — функций с иным `search_path` нет.
- Пустой `search_path` означает, что неквалифицированное имя не разрешится; все обращения в телах функций квалифицированы (`public.*`, `app.*`, `auth.*`, `pg_catalog.*`).
- Динамический SQL (`EXECUTE`, `format(...)` с последующим выполнением) в `SECURITY DEFINER` не используется: поиск по `prosrc` дал 0 совпадений.
- `public` и `app` недоступны клиентским ролям на `CREATE`, поэтому подмена таблиц через `authenticated`/`anon` невозможна.
- Владелец функций и таблиц — `postgres`. В локальном кластере это суперпользователь; в Supabase — владелец объектов. Это осознанная граница доверия: корректность проверок внутри функций критична.
- Остаточный риск: ошибка авторизации внутри `SECURITY DEFINER`-функции может дать доступ к чужим данным. Поэтому тела функций проверялись отдельно; ниже зафиксированы найденные информационные оракулы.

## 6. Генератор приглашений

Текущая реализация (`0006_security_hardening.sql`):

```sql
while char_length(v_result) < 10 loop
  v_bytes := pg_catalog.sha256(
    pg_catalog.convert_to(
      pg_catalog.gen_random_uuid()::text || pg_catalog.clock_timestamp()::text,
      'UTF8'
    )
  );

  for v_index in 0 .. pg_catalog.length(v_bytes) - 1 loop
    v_byte := pg_catalog.get_byte(v_bytes, v_index);

    if v_byte < 240 then
      v_result := v_result || pg_catalog.substr(c_alphabet, (v_byte % 30) + 1, 1);
      exit when pg_catalog.char_length(v_result) = 10;
    end if;
  end loop;
end loop;
```

### 6.1. Параметры

| Параметр | Значение |
|---|---|
| Длина кода | 10 символов |
| Алфавит | `23456789ABCDEFGHJKMNPQRSTVWXYZ` (30 символов) |
| Принятые байты | `0..239`; `240..255` отбрасываются |
| Modulo bias | отсутствует: `240 / 30 = 8` без остатка |
| Пространство кодов | `30^10 = 590 490 000 000 000 ≈ 5.9·10^14` |
| Энтропия | `10 · log2(30) ≈ 49.07 бита` |
| Источник случайности | `gen_random_uuid()` — 122 случайных бита, `pg_strong_random` |
| `clock_timestamp()` | предсказуем, энтропии не добавляет |
| Хеш в БД | SHA-256 без соли/pepper |
| Хранение | `campaign_invitations.token_hash bytea NOT NULL UNIQUE` |
| Восстановление кода | напрямую невозможно; только перебор |

### 6.2. Эмпирическая проверка

Выборка 20 000 кодов:

```text
n=20000, min_len=10, max_len=10, not_ten=0, distinct_codes=20000, invalid_chars=0
used_chars=23456789ABCDEFGHJKMNPQRSTVWXYZ, used_count=30
```

Выборка 100 000 кодов:

```text
n=100000, distinct_codes=100000, invalid=0
first-char chi-square (df=29): 31.00, min_cnt=3194, max_cnt=3422
```

Для df=29 критическое значение при 5 % ≈ 42.56, при 1 % ≈ 49.59. Значение 31.00 в пределах нормы; распределение первого символа равномерно. Промежуточная выборка 20 000 дала chi-square 49.12 (около 1 % хвоста), но на 100 000 отклонение исчезло — это флуктуация, а не bias.

Частоты всех 30 символов на 200 000 знаках лежат в диапазоне 6534–6831 при ожидании 6666.7; грубая проверка не выявила перекоса.

Rejection sampling корректен: вероятность принять байт `240/256 = 93.75 %`, ожидаемое число байт на код ≈ 10.67.

### 6.3. Коллизии

- На `token_hash` есть `UNIQUE`; повторная запись того же хеша невозможна.
- `public.create_campaign_invitation()` не выполняет повтор при `unique_violation` (`23505`): один `INSERT`, при коллизии создание приглашения завершится ошибкой.
- Вероятность коллизии среди `N` приглашений ≈ `N² / (2 · 30^10)`:
  - `N = 100 000` → ≈ `8.5·10^-6`;
  - `N = 1 000 000` → ≈ `8.5·10^-4` (0.085 %).
- Для ожидаемых масштабов риск низкий, но повтор с новым кодом — дешёвая защита.

### 6.4. Хранение хеша и офлайн-перебор

- Хранится SHA-256 от нормализованного кода (`upper(btrim(...))`, удаление символов вне `A-Z0-9`). Код возвращается один раз при создании приглашения.
- Хеш не содержит соли/секрета. При утечке дампа БД код можно перебрать офлайн:
  - пространство `2^49.07 ≈ 5.9·10^14`;
  - при `10^10` SHA-256/с — около 16.4 часа;
  - при `10^11` SHA-256/с — около 1.6 часа;
  - при `10^12` SHA-256/с — около 9.8 минуты.
- `token_hash` недоступен `authenticated` (проверено), поэтому риск реализуется только при компрометации БД/бэкапа или `service_role`.
- Рекомендация: HMAC-SHA-256 с серверным секретом (pepper), либо длина 12–13 символов (≈59–64 бита), либо Argon2/scrypt для хранения. Для одноразовых приглашений с коротким сроком достаточно 64+ бит и pepper.

## 7. Дефекты и риски

Прямой эскалации привилегий не найдено. Ниже — открытые и уже исправленные пункты.

| ID | Серьёзность | Статус | Дефект / риск | Доказательство | Рекомендация |
|---|---|---|---|---|---|
| F-01 | Средняя (при утечке БД) | открыт | Несолёный SHA-256 от кода с энтропией ≈49 бит; офлайн-перебор реален | Раздел 6; `token_hash` без соли, `30^10 ≈ 5.9·10^14` | Pepper/HMAC, длина 12–13+ символов или Argon2 |
| F-02 | Низкая | открыт, подтверждён повторно | `remove_campaign_member` до проверки прав раскрывает членство и роль владельца произвольного пользователя разными SQLSTATE/сообщениями | Владелец → `42501 «Владельца нельзя удалить»`; участник → `42501 «Недостаточно прав»`; не участник → `P0002 «Участник не найден»` | Сначала проверять права актора; единый код ошибки; тест на отсутствие оракула |
| F-03 | Низкая | открыт, подтверждён повторно | `revoke_campaign_invitation` до проверки прав раскрывает существование приглашения по UUID | Существующее → `42501 «Недостаточно прав»`; отсутствующее → `P0002 «Приглашение не найдено»` | Проверять права до выборки или единый `P0002`; тест |
| F-04 | Низкая | открыт | `campaign_settings.updated_by` выдан `authenticated` на UPDATE; триггер не перезаписывает его | `grant update (settings, updated_by)`; триггер меняет только `version`/`updated_at` | Убрать `updated_by` из клиентского гранта; ставить из `auth.uid()` |
| F-05 | Очень низкая | открыт | Нет повтора при коллизии `token_hash` | `create_campaign_invitation` делает один `INSERT`; `UNIQUE` даёт `23505` | Цикл с ограниченным числом повторов |
| F-06 | Низкая (UX/контракт) | открыт | Нет явной валидации `p_max_uses` и `p_expires_in`; отказ приходит из check-ограничений с `23514`, а не с понятным `22023` | `max_uses=0/1001` → `23514`; `interval '-1 day'` → `23514` | Явные проверки и понятные ошибки; граничные тесты |
| F-07 | Очень низкая | открыт | `profiles` INSERT выдан таблично: клиент может задать `created_at`/`updated_at` своей строки | Каталог: INSERT по всем колонкам `profiles` | Оставить только нужные колонки или перезаписывать метки триггером |
| F-08 | Информационная | **исправлен в 0006** | `handle_new_user` имел `EXECUTE` у `authenticated` | После 0006: `authenticated` → `42501` | — |
| F-09 | Информационная | by design | `service_role` обходит RLS и имеет ALL на таблицы/последовательности | `rolbypassrls = t`, ACL | Защищать service key, не использовать в клиенте, аудит серверных задач |
| F-10 | Информационная | **исправлен в 0006** | `random()` участвовал в генераторе | В 0006 `random()` удалён; остаётся `clock_timestamp()` как безвредная примесь | — |
| F-11 | Средняя (онлайн) | открыт | Нет rate limiting для `redeem_campaign_invitation`; 49 бит не отменяют ограничение онлайн-попыток | В дереве нет Edge Function/лимитера; ADR-0005 относит это на отдельный слой | Лимит по IP/user ID, задержки, наблюдаемость неуспешных попыток |
| F-12 | Низкая (среда) | ограничение | `pg_default_acl` локально пуст; в Supabase default privileges могут отличаться | 0 строк в `pg_default_acl` | Проверить в реальном проекте; при необходимости `ALTER DEFAULT PRIVILEGES ... REVOKE` |

### 7.1. Подтверждение оракулов (фактические сообщения)

Тест выполнялся в транзакции с фикстурами, от имени `authenticated` с `sub` постороннего пользователя:

```text
remove owner              -> 42501 | Владельца нельзя удалить из кампании.
remove player (member)    -> 42501 | Недостаточно прав для удаления участника.
remove nonmember          -> P0002 | Участник не найден.
revoke existing invitation-> 42501 | Недостаточно прав для отзыва приглашения.
revoke missing invitation -> P0002 | Приглашение не найдено.
```

Данные не изменяются: обе функции завершаются ошибкой до `UPDATE`. Это подтверждает F-02 и F-03 на текущем состоянии `22c9aa8`.

### 7.2. Что исправлено миграцией 0006

- Генератор: корректный rejection sampling по байтам, без пустых символов и modulo bias.
- Все функции `public`/`app` получили `search_path = ''`; неквалифицированные имена невозможны.
- `CREATE` на `public`/`app` отозван у клиентских ролей.
- Широкий `EXECUTE` заменён allowlist: `authenticated` получил только 8 RPC и 3 обёртки; `generate_invitation_code`, `hash_invitation_code`, `handle_new_user` и служебные функции недоступны клиенту.
- Добавлен регрессионный тест `04_security_hardening.sql`.

## 8. Ограничения проверки

1. Проверка выполнена на обычном PostgreSQL 16.10 с тестовым shim `bootstrap.sql`, а не на реальном Supabase stack. PostgREST, GoTrue, Storage, Realtime, Kong и реальные JWT не проверялись.
2. Supabase CLI и Docker не установлены; локальный Supabase stack не запускался. Это блокер для полной проверки Supabase, а не обойдённое ограничение.
3. `auth.uid()` в тестах имитируется через GUC `request.jwt.claims`; подпись JWT и поведение PostgREST не проверялись.
4. `pg_default_acl` в локальной БД пуст. Default privileges реального Supabase могут отличаться.
5. Тесты выполнялись от `postgres` с `SET ROLE anon/authenticated/service_role`; это не эквивалентно сетевым запросам через PostgREST.
6. Конкурентные тесты используют независимые psql-соединения, а не HTTP-нагрузку.
7. `FORCE ROW LEVEL SECURITY` не включён; владелец таблиц (`postgres`) обходит RLS. Это осознанная основа схемы `SECURITY DEFINER`, но при смене владельца объектов поведение изменится.
8. Порт `127.0.0.1:55432` был недоступен; тесты запускались на `::1:55436`. Это отклонение среды, не изменение проекта.
9. Не проверялись производительность, нагрузка, резервное копирование, утечки через логи и мониторинг.
10. Схема `tests` и `auth.users` из `bootstrap.sql` не входят в production-миграции; их права нельзя переносить в Supabase.
11. Статический аудит `reports/audits/GE-008-audit.md` выполнен другим каналом; он не является независимым подтверждением этого runtime-прогона.

## 9. Рекомендации

1. **Приглашения:** добавить pepper/HMAC или увеличить длину кода до 12–13 символов; рассмотреть Argon2/scrypt; добавить повтор при `23505`.
2. **Оракулы:** в `remove_campaign_member` и `revoke_campaign_invitation` проверять права актора до раскрытия существования объекта; возвращать единый код ошибки; добавить тесты на отсутствие оракула.
3. **Аудит-поля:** убрать `updated_by` из клиентского UPDATE-гранта; ставить из `auth.uid()` в триггере/RPC. Ограничить `created_at`/`updated_at` в `profiles`.
4. **Валидация:** явно проверять `p_max_uses` (1..1000) и `p_expires_in` (> 0); возвращать `22023` с понятным сообщением; добавить граничные тесты.
5. **Rate limiting:** ограничить попытки погашения приглашений на уровне API/прокси, даже при офлайн-стойкости хеша.
6. **Supabase:** проверить `pg_default_acl` и default privileges в реальном проекте; при необходимости добавить `ALTER DEFAULT PRIVILEGES ... REVOKE` для `anon`/`authenticated`.
7. **CI:** добавить автоматическую проверку каталога (`has_function_privilege`, `has_schema_privilege`, `relrowsecurity`, `prosecdef`, `proconfig`) в среде, близкой к Supabase.
8. **service_role:** ограничить использование, ротацию ключа и аудит серверных вызовов.
9. **Документация:** отразить в `docs/security/rls.md` фактическую матрицу прав и найденные ограничения.
10. **Supabase-этап:** после установки Supabase CLI/Docker повторить suite на `supabase start` и проверить RPC через PostgREST с anon key и пользовательским JWT.

## 10. Команды воспроизведения

```powershell
# 1. Git
git fetch origin
git merge --ff-only origin/development
git status -sb
git rev-parse HEAD

# 2. PostgreSQL (в этой сессии — из-за занятого 55432)
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 start
# при недоступности 127.0.0.1:55432:
# pg_ctl -D "$env:LOCALAPPDATA\gurps-easy-dev\pgdata" `
#   -l "$env:LOCALAPPDATA\gurps-easy-dev\pg.log" `
#   -o "-p 55436 -c listen_addresses=::1" -w start

# 3. Основные SQL-тесты
powershell -NoProfile -ExecutionPolicy Bypass -File "supabase\tests\run-tests.ps1" `
  -Database gurps_easy_test_ge008 -PgHost '::1' -Port 55436

# 4. Конкурентные тесты
powershell -NoProfile -ExecutionPolicy Bypass -File "supabase\tests\concurrency.ps1" `
  -Database gurps_easy_test_ge008_conc -PgHost '::1' -Port 55436

# 5. Каталог прав
$psql = "$env:LOCALAPPDATA\gurps-easy-dev\pgsql\bin\psql.exe"
& $psql -h '::1' -p 55436 -U postgres -d gurps_easy_test_ge008 -c @"
select n.nspname, p.proname, pg_get_userbyid(p.proowner) as owner,
       p.prosecdef, p.proconfig, p.proacl
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public','app') order by 1,2;
"@

# 6. Проверка клиентских прав
& $psql -h '::1' -p 55436 -U postgres -d gurps_easy_test_ge008 `
  -c "set role authenticated; select public.generate_invitation_code();"
```

Контрольные суммы проверенных файлов:

```text
SHA-256 0006_security_hardening.sql  8b412a27cac5481622b581cc0573e45d7192655867ea0cd906a301dab0d7229d
SHA-256 04_security_hardening.sql    0e2580148464119d9285002b49cd09985efa3c864e531ffa5dfedbef847fb0c2
SHA-256 config.toml                  2050bb12132c0cba9b3df091fdc90e2fa35d7283e9d841a7dd43770c160f30d2
```

## 11. Публикация

- Ветка: `development`.
- Изменённый файл: `reports/latest-opencode-report.md` (полная замена; предыдущая версия относилась к состоянию до `0006` и в Git не публиковалась).
- Код, SQL-миграции, тесты, конфигурация и зависимости не изменялись.
- `main` не изменялся; force push не использовался; ветки и файлы не удалялись.
- Отчёт опубликован коммитом `981bae42f86853e0ec09d92daca658600f5fc980`.
- `git push origin development` → `22c9aa8..981bae4  development -> development`, exit code `0`.
- `git ls-remote origin refs/heads/development` после push → `981bae42f86853e0ec09d92daca658600f5fc980`.
- Настоящая строка со SHA добавлена отдельным docs-коммитом (метаданные публикации); проверенное состояние кода остаётся `22c9aa8`.

## 12. Итоговый статус

| Пункт | Статус |
|---|---|
| Git-состояние и fast-forward проверены | да |
| SQL-тесты `01`–`04` | пройдены (136 проверок) |
| Конкурентные тесты | пройдены (43 `ok`, 0 `FAIL`) |
| Эффективные права каталога | проверены |
| `SECURITY DEFINER` | 14 функций, все проверены |
| Генератор приглашений | проанализирован, 100 000 генераций |
| Supabase CLI/Docker | не установлены, полная проверка stack не выполнена (блокер) |
| Изменения кода | нет |
| Публикация отчёта | выполнена обычным docs-коммитом `981bae4` |

Статус `audited` не присваивается: это отчёт исполнителя runtime-проверки. Независимое подтверждение должно быть выполнено отдельно.
