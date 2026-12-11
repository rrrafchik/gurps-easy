# Модель данных GURPS Easy 2

| Поле | Значение |
|---|---|
| Статус | `draft` — требует утверждения перед созданием миграций |
| СУБД | PostgreSQL 15+ (Supabase) |
| Связанные ADR | 0002, 0004, 0005 |

## 1. Принципы

1. Идентификаторы — `uuid`, генерируются `gen_random_uuid()`.
2. Время — `timestamptz`, всегда UTC.
3. `auth.users` принадлежит Supabase Auth; прикладные данные — в `public`.
4. Профиль создаётся триггером при регистрации, а не клиентом.
5. Гибкие настройки — `jsonb` с проверкой типа; всё остальное — нормализованные колонки.
6. Удаление кампании — архивирование (`archived_at`), а не физическое удаление.
7. История действий — отдельная таблица `audit_log`, только добавление.
8. Права проверяются RLS и SQL-функциями, не интерфейсом.

## 2. ERD

```mermaid
erDiagram
  auth_users ||--|| profiles : "1:1"
  profiles ||--o{ campaigns : "владеет"
  profiles ||--o{ campaign_members : "участвует"
  campaigns ||--o{ campaign_members : "содержит"
  campaigns ||--|| campaign_settings : "настройки"
  campaigns ||--o{ campaign_invitations : "приглашения"
  campaigns ||--o{ audit_log : "история"
  profiles ||--o{ audit_log : "автор"

  profiles {
    uuid id PK
    text display_name
    text locale
    text avatar_path
    timestamptz created_at
    timestamptz updated_at
  }
  campaigns {
    uuid id PK
    uuid owner_id FK
    text title
    text summary
    text description
    campaign_status status
    timestamptz created_at
    timestamptz updated_at
    timestamptz archived_at
  }
  campaign_members {
    uuid campaign_id PK
    uuid user_id PK
    campaign_role role
    timestamptz joined_at
    timestamptz removed_at
    uuid invited_by FK
  }
  campaign_settings {
    uuid campaign_id PK
    jsonb settings
    integer version
    uuid updated_by FK
    timestamptz updated_at
  }
  campaign_invitations {
    uuid id PK
    uuid campaign_id FK
    uuid created_by FK
    campaign_role role
    bytea token_hash
    timestamptz expires_at
    integer max_uses
    integer used_count
    timestamptz revoked_at
    timestamptz created_at
  }
  audit_log {
    bigint id PK
    uuid campaign_id FK
    uuid actor_id FK
    text action
    text entity_type
    uuid entity_id
    jsonb details
    timestamptz created_at
  }
```

## 3. Перечисления

```sql
create type public.campaign_role as enum ('owner', 'gm', 'player');
create type public.campaign_status as enum ('draft', 'active', 'paused', 'archived');
```

`owner` — ровно один на кампанию. `gm` — несколько. `player` — остальные. Новые роли добавляются миграцией, без переделки таблиц.

## 4. Таблицы

### 4.1. `public.profiles`

| Колонка | Тип | Ограничения |
|---|---|---|
| `id` | `uuid` | PK, FK → `auth.users(id)` `on delete cascade` |
| `display_name` | `text` | `not null`, длина 1–80 |
| `locale` | `text` | `not null default 'ru'`, `check in ('ru','en')` |
| `avatar_path` | `text` | nullable, путь в Storage |
| `created_at` | `timestamptz` | `not null default now()` |
| `updated_at` | `timestamptz` | `not null default now()` |

Индексы: PK достаточно; поиск по имени — `citext` или `lower(display_name)` позже, при появлении поиска.

### 4.2. `public.campaigns`

| Колонка | Тип | Ограничения |
|---|---|---|
| `id` | `uuid` | PK |
| `owner_id` | `uuid` | `not null`, FK → `profiles(id)` `on delete restrict` |
| `title` | `text` | `not null`, длина 1–120 |
| `summary` | `text` | nullable, до 280 |
| `description` | `text` | nullable, до 10 000 |
| `status` | `campaign_status` | `not null default 'draft'` |
| `created_at` | `timestamptz` | `not null default now()` |
| `updated_at` | `timestamptz` | `not null default now()` |
| `archived_at` | `timestamptz` | nullable |

Индексы: `(owner_id)`, `(status, updated_at desc)`, частичный `(owner_id) where archived_at is null`.

### 4.3. `public.campaign_members`

| Колонка | Тип | Ограничения |
|---|---|---|
| `campaign_id` | `uuid` | FK → `campaigns(id)` `on delete cascade` |
| `user_id` | `uuid` | FK → `profiles(id)` `on delete cascade` |
| `role` | `campaign_role` | `not null` |
| `joined_at` | `timestamptz` | `not null default now()` |
| `removed_at` | `timestamptz` | nullable |
| `invited_by` | `uuid` | nullable, FK → `profiles(id)` `on delete set null` |

Ограничения:

- PK `(campaign_id, user_id)`;
- частичный уникальный индекс: `unique (campaign_id) where role = 'owner' and removed_at is null`;
- `check (removed_at is null or removed_at >= joined_at)`.

Индексы: `(user_id) where removed_at is null`, `(campaign_id) where removed_at is null`.

Триггер `campaign_members_guard_owner` запрещает менять или удалять строку владельца, кроме как через `transfer_campaign_ownership()` и внутренние функции.

### 4.4. `public.permissions` и `public.role_permissions`

```sql
create table public.permissions (
  code text primary key check (code ~ '^[a-z]+(\.[a-z_]+)+$'),
  description text not null
);

create table public.role_permissions (
  role public.campaign_role not null,
  permission_code text not null references public.permissions(code) on delete cascade,
  primary key (role, permission_code)
);
```

Базовый набор разрешений:

| Код | owner | gm | player |
|---|---|---|---|
| `campaign.view` | да | да | да |
| `campaign.edit` | да | да | нет |
| `campaign.archive` | да | нет | нет |
| `campaign.settings.edit` | да | да | нет |
| `campaign.members.view` | да | да | да |
| `campaign.members.manage` | да | да | нет |
| `campaign.roles.manage` | да | нет | нет |
| `invitation.create` | да | да | нет |
| `invitation.revoke` | да | да | нет |
| `invitation.view` | да | да | нет |
| `audit.view` | да | да | нет |

Разрешения проверяются SQL-функцией `has_campaign_permission(campaign_id, user_id, code)`, а не повторяются в каждой политике.

### 4.5. `public.campaign_settings`

| Колонка | Тип | Ограничения |
|---|---|---|
| `campaign_id` | `uuid` | PK, FK → `campaigns(id)` `on delete cascade` |
| `settings` | `jsonb` | `not null default '{}'`, `check (jsonb_typeof(settings) = 'object')` |
| `version` | `integer` | `not null default 1`, `check (version > 0)` |
| `updated_by` | `uuid` | nullable, FK → `profiles(id)` `on delete set null` |
| `updated_at` | `timestamptz` | `not null default now()` |

Настройки создаются триггером вместе с кампанией. Версия увеличивается при каждом изменении — это основа будущих версий профилей правил (ТЗ §10.4).

### 4.6. `public.campaign_invitations`

| Колонка | Тип | Ограничения |
|---|---|---|
| `id` | `uuid` | PK |
| `campaign_id` | `uuid` | `not null`, FK → `campaigns(id)` `on delete cascade` |
| `created_by` | `uuid` | `not null`, FK → `profiles(id)` `on delete cascade` |
| `role` | `campaign_role` | `not null`, `check (role <> 'owner')` |
| `token_hash` | `bytea` | `not null unique` |
| `expires_at` | `timestamptz` | `not null` |
| `max_uses` | `integer` | `not null default 1`, `check (max_uses between 1 and 1000)` |
| `used_count` | `integer` | `not null default 0`, `check (used_count between 0 and max_uses)` |
| `revoked_at` | `timestamptz` | nullable |
| `created_at` | `timestamptz` | `not null default now()` |

Индексы: `(campaign_id, created_at desc)`, `(expires_at) where revoked_at is null`.

Код приглашения в открытом виде не хранится: только SHA-256 хеш (ADR-0005).

### 4.7. `public.audit_log`

| Колонка | Тип | Ограничения |
|---|---|---|
| `id` | `bigint` | PK, `generated always as identity` |
| `campaign_id` | `uuid` | nullable, FK → `campaigns(id)` `on delete set null` |
| `actor_id` | `uuid` | nullable, FK → `profiles(id)` `on delete set null` |
| `action` | `text` | `not null` |
| `entity_type` | `text` | `not null` |
| `entity_id` | `uuid` | nullable |
| `details` | `jsonb` | `not null default '{}'` |
| `created_at` | `timestamptz` | `not null default now()` |

Индексы: `(campaign_id, created_at desc)`, `(actor_id, created_at desc)`.

Записи добавляются только функциями и триггерами. Прямые `insert/update/delete` запрещены для `authenticated`.

## 5. Функции

| Функция | Назначение | Режим |
|---|---|---|
| `handle_new_user()` | создать профиль после регистрации | триггер на `auth.users` |
| `set_updated_at()` | обновлять `updated_at` | триггер |
| `app.has_campaign_permission(cid, uid, code)` | проверка права для внутренних вызовов | `stable`, `security definer` |
| `app.is_campaign_member(cid, uid)` | членство для внутренних вызовов | `stable`, `security definer` |
| `app.shares_campaign_with(uid)` | профили соратников | `stable`, `security definer` |
| `app.has_permission(cid, code)` | право текущего пользователя для политик | `stable`, `security definer` |
| `app.is_member(cid)` | членство текущего пользователя для политик | `stable`, `security definer` |
| `create_campaign(title, summary, description)` | кампания + владелец + настройки | `security definer` |
| `archive_campaign(cid)` | архивирование | `security definer` |
| `create_campaign_invitation(...)` | выпуск кода | `security definer` |
| `revoke_campaign_invitation(id)` | отзыв | `security definer` |
| `redeem_campaign_invitation(code)` | погашение | `security definer` |
| `change_member_role(cid, uid, role)` | смена роли | `security definer` |
| `remove_campaign_member(cid, uid)` | удаление участника | `security definer` |
| `transfer_campaign_ownership(cid, uid)` | передача владения | `security definer` |

Все `security definer` функции обязаны использовать минимальный безопасный `search_path` (в текущей реализации — пустой `search_path`), полностью квалифицировать пользовательские объекты схемами и проверять `auth.uid()` внутри. Права `CREATE` для клиентских ролей на схемы приложения запрещены.

Проверки доступа живут в схеме `app`, которая не публикуется PostgREST. Клиентские политики вызывают только `app.is_member(cid)` и `app.has_permission(cid, code)`, не принимающие чужой `user_id`. Публичные функции `public.is_campaign_member`, `public.has_campaign_permission`, `public.shares_campaign_with` удалены в `0005_harden_rpc.sql`.

Миграция `0006_security_hardening.sql` исправляет генератор приглашений, ограничивает RPC allowlist-ом и устанавливает пустой `search_path` для функций. Она не изменяет опубликованные миграции `0001`–`0005`.

## 6. Будущие сущности (не создаются сейчас)

| Сущность | Этап | Комментарий |
|---|---|---|
| `characters` | 7 | `campaign_id`, `owner_id`, `data jsonb`, версии |
| `character_versions` | 7 | история изменений персонажа |
| `campaign_rule_profiles` | 7 | версии профиля правил кампании |
| `game_sessions`, `session_events` | 7 | журнал сессий |
| `npcs`, `items`, `maps` | 7–8 | игровые модули |
| `content_packs` | 8 | декларативные пакеты контента |

Задел: `campaign_settings.version` и `audit_log` позволяют добавить версионирование без переделки существующих таблиц.

## 7. Миграции

| Файл | Содержимое |
|---|---|
| `0001_init.sql` | типы, 8 таблиц, индексы, ограничения, триггеры `updated_at` и `handle_new_user` |
| `0002_functions.sql` | `security definer` функции, вспомогательные функции, триггер `validate_campaign_owner`, аудит |
| `0003_rls.sql` | `enable row level security`, политики, `grant` ролям `authenticated` / `service_role` |
| `0004_seed_permissions.sql` | справочник разрешений и матрица ролей |
| `0005_harden_rpc.sql` | схема `app`, удаление публичных проверок, ограничение ролей приглашений, блокировки при погашении и работе с участниками |

Порядок обязателен: RLS-политики ссылаются на функции из `0002` и обновляются в `0005`; `0002` вызывает `audit_log` из `0001`. Расширение `pgcrypto` не используется: `sha256()` и `gen_random_uuid()` входят в ядро PostgreSQL 13+.

Проверка миграций выполняется на локальном PostgreSQL: `supabase/tests/run-tests.ps1` создаёт тестовую базу, применяет `supabase/tests/bootstrap.sql` (заглушки `auth.users`, `auth.uid()` и ролей Supabase), затем миграции по порядку и SQL-тесты. Конкурентные сценарии — `supabase/tests/concurrency.ps1`. Подробности — `docs/deployment/local-postgres.md`.

## 8. Целостность и удаление

| Действие | Поведение |
|---|---|
| Удаление пользователя Supabase | `profiles` каскадно; членства и приглашения каскадно |
| Удаление кампании | только через `archive_campaign`, физически строки остаются |
| Владелец архивированной кампании | может восстановить (`status = 'active'`) |
| Удаление участника | `removed_at`, история сохраняется |
| Отзыв приглашения | `revoked_at`, строка остаётся для аудита |

Физическое `delete` кампаний не предоставляется API. Это защита от необратимой потери данных.

## 9. Открытые вопросы

1. Нужен ли гостевой доступ к кампании без регистрации — пока нет.
2. Ограничение количества кампаний на пользователя — не вводится.
3. Публичные кампании и каталог — не в MVP.
4. Хранение аватаров — `storage` бакет `avatars` с путём `{user_id}/avatar.webp`.
