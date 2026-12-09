# Безопасность и RLS

| Поле | Значение |
|---|---|
| Статус | `draft` — проектирование |
| Связанные документы | `docs/architecture/data-model.md`, ADR-0002, ADR-0004 |
| ТЗ | v2.0 §6.2, §6.3 |

## 1. Модель доступа

Роли PostgreSQL в Supabase:

| Роль | Назначение |
|---|---|
| `anon` | неаутентифицированный клиент |
| `authenticated` | пользователь с JWT |
| `service_role` | серверные задачи, обходит RLS; в браузер не попадает |

RLS включён на всех таблицах `public` без исключений. Политики по умолчанию запрещают всё; доступ выдаётся явно.

Идентификатор пользователя — `auth.uid()`, извлекается из JWT. Клиент не может его подделать.

## 2. Вспомогательные функции

```sql
create or replace function public.is_campaign_member(cid uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.campaign_members m
    where m.campaign_id = cid
      and m.user_id = uid
      and m.removed_at is null
  );
$$;

create or replace function public.has_campaign_permission(cid uuid, uid uuid, code text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.campaign_members m
    join public.role_permissions rp on rp.role = m.role
    where m.campaign_id = cid
      and m.user_id = uid
      and m.removed_at is null
      and rp.permission_code = code
  );
$$;
```

Функции объявлены `security definer`, чтобы RLS на `campaign_members` не вызывал рекурсию при вычислении политик.

`shares_campaign_with(uid)` возвращает `true`, если текущий пользователь и `uid` состоят в одной активной кампании. Используется только для чтения профилей соратников.

## 3. Матрица политик

Обозначения: `S` — select, `I` — insert, `U` — update, `D` — delete.

| Таблица | Операция | Политика |
|---|---|---|
| `profiles` | S | `id = auth.uid()` или `shares_campaign_with(id)` |
| `profiles` | I | `id = auth.uid()` |
| `profiles` | U | `id = auth.uid()`; менять можно только `display_name`, `locale`, `avatar_path` |
| `profiles` | D | запрещено (удаление через Auth) |
| `campaigns` | S | `is_campaign_member(id, auth.uid())` |
| `campaigns` | I | запрещено напрямую; только `create_campaign()` |
| `campaigns` | U | `has_campaign_permission(id, auth.uid(), 'campaign.edit')`; `owner_id` менять нельзя |
| `campaigns` | D | запрещено |
| `campaign_members` | S | `is_campaign_member(campaign_id, auth.uid())` |
| `campaign_members` | I/U/D | запрещено напрямую; только функции |
| `campaign_settings` | S | `has_campaign_permission(campaign_id, auth.uid(), 'campaign.view')` |
| `campaign_settings` | U | `... 'campaign.settings.edit'` |
| `campaign_settings` | I/D | запрещено; создаётся триггером |
| `campaign_invitations` | S | `... 'invitation.view'`; колонка `token_hash` недоступна |
| `campaign_invitations` | I/U/D | запрещено; только функции |
| `permissions`, `role_permissions` | S | `true` для `authenticated` |
| `permissions`, `role_permissions` | I/U/D | запрещено |
| `audit_log` | S | `has_campaign_permission(campaign_id, auth.uid(), 'audit.view')` |
| `audit_log` | I/U/D | запрещено; пишут функции и триггеры |

## 4. Защита от повышения привилегий

1. Прямой `UPDATE campaign_members.role` невозможен: нет политики `UPDATE`, нет грантов.
2. `change_member_role()` проверяет, что вызывающий — владелец, и что новая роль не `owner`.
3. Триггер `campaign_members_guard_owner` запрещает изменять и удалять строку владельца.
4. `transfer_campaign_ownership()` выполняется в транзакции: понижает прежнего владельца до `gm`, повышает нового до `owner`, обновляет `campaigns.owner_id`.
5. `campaigns.owner_id` защищён триггером: менять разрешено только функции передачи владения.
6. Функция `redeem_campaign_invitation()` не принимает `user_id` — берёт `auth.uid()`.
7. Все функции валидируют принадлежность кампании и права до вызова `insert/update`.

## 5. Приглашения

Код генерируется на сервере в SQL-функции: 10 символов Crockford Base32 (50 бит энтропии). В БД хранится `sha256(code)` в `token_hash`.

Погашение:

```sql
update public.campaign_invitations
   set used_count = used_count + 1
 where token_hash = sha256(convert_to(upper(trim(p_code)), 'UTF8'))
   and revoked_at is null
   and expires_at > now()
   and used_count < max_uses
returning id, campaign_id, role;
```

Одна атомарная инструкция исключает гонку при одновременном вводе кода. Дополнительно вводится ограничение попыток на уровне клиента и, в будущем, на уровне edge-функции.

Правила:

- повторное погашение тем же пользователем не создаёт дубль (PK и `on conflict do nothing`);
- владелец кампании не может погасить приглашение;
- отозванное или просроченное приглашение не действует;
- код нельзя получить обратно из БД.

## 6. Storage

| Бакет | Политика |
|---|---|
| `avatars` | чтение всем аутентифицированным, запись только в `{user_id}/...` |
| `campaign-files` | чтение участникам кампании, запись с правом `campaign.edit` |

Путь объекта начинается с `campaign_id/`, по нему вычисляется право.

## 7. Тестирование RLS

Тесты выполняются на реальном PostgreSQL с Supabase-подобными ролями. Каждый тест:

1. Создаёт двух пользователей и кампанию.
2. Выполняет `set local role authenticated` и подставляет `request.jwt.claims` с `sub`.
3. Проверяет выборку и изменение.
4. Ожидает `0 строк` или ошибку для запрещённой операции.

Обязательные сценарии:

| № | Сценарий | Ожидание |
|---|---|---|
| 1 | Чужой профиль | не виден |
| 2 | Профиль соратника по кампании | виден |
| 3 | Чужая кампания | не видна |
| 4 | Чужая кампания: `update` | 0 строк |
| 5 | Игрок меняет название | 0 строк |
| 6 | Игрок вызывает `change_member_role` | ошибка |
| 7 | Игрок повышает себя до `gm` прямым `update` | 0 строк |
| 8 | Мастер создаёт приглашение | успех, код возвращён один раз |
| 9 | Повторное погашение кода | ошибка, `used_count` не растёт |
| 10 | Просроченный код | ошибка |
| 11 | Отозванный код | ошибка |
| 12 | Владелец пытается погасить свой код | ошибка |
| 13 | Передача владения | роли и `owner_id` согласованы |
| 14 | Удаление владельца из участников | запрещено |
| 15 | Чтение `audit_log` игроком | 0 строк |
| 16 | Чтение `audit_log` мастером | видны записи кампании |
| 17 | `service_role` обходит RLS | подтверждение конфигурации |

## 8. Ограничения

- Тесты RLS требуют PostgreSQL; на машине разработки его пока нет.
- Политики Storage проверяются отдельно после подключения Supabase Storage.
- Ограничение частоты запросов к Auth и RPC — задача edge-функции или reverse proxy, не RLS.
