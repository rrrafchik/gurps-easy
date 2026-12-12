# API версии 2

| Поле | Значение |
|---|---|
| Статус | `draft` — предварительная карта API; не является полностью проверенным контрактом |
| Транспорт | HTTPS, JSON |
| Основа | Supabase Auth + PostgREST + RPC |
| Схема PostgREST | `public` (внутренняя `app` не публикуется) |
| Источник проверки | миграции `0001`–`0009`, GE-013/GE-014 local evidence, GE-015.4 client tests 35/35 PASS по пользовательскому выводу; GE-015.5 permission helper добавлен, тест pending |

> Важно: документ частично сверён с SQL и эффективными ACL. Пользователь подтвердил 35/35 клиентских unit tests для GE-015.4 и основной сценарий двух аккаунтов. Новая обёртка has_campaign_permission из GE-015.5 ещё требует локального запуска теста и runtime проверки. Не считать наличие UI доказательством работы RPC.

## 1. Общие правила

- Базовый URL: `${SUPABASE_URL}`.
- Заголовок `apikey` содержит публичный publishable/anon key.
- Для пользовательских операций `Authorization: Bearer <access_token>`.
- Идентификатор пользователя определяется сервером из JWT; клиент не передаёт actor/user id для определения текущего пользователя.
- Типичная ошибка PostgREST: `{ code, message, details, hint }`; формат Auth ошибок может отличаться.
- Клиент показывает понятное русское сообщение, не раскрывая SQL и внутренние детали.
- Пагинация: `Range` или `limit` + `offset`; сортировка через `order`.
- Для RPC использовать только функции, явно выданные роли `authenticated` в миграциях. Внутренние функции `app.*` клиенту недоступны.
- Не помещать service_role key в браузер.

## 2. Аутентификация

| Действие | Запрос |
|---|---|
| Регистрация | `POST /auth/v1/signup` с `{ email, password }` |
| Вход | `POST /auth/v1/token?grant_type=password` |
| Обновление токена | `POST /auth/v1/token?grant_type=refresh_token` |
| Выход | `POST /auth/v1/logout` |
| Текущий пользователь | `GET /auth/v1/user` |
| Восстановление пароля | `POST /auth/v1/recover` |
| Смена пароля | `PUT /auth/v1/user` |

Точный Auth flow, redirect URLs, подтверждение email и refresh lifecycle должны быть проверены для целевого режима развёртывания. Локальная конфигурация сейчас использует `site_url=http://127.0.0.1:5173`, email confirmations выключены.

## 3. Профили

### Получить профиль текущего пользователя

```http
GET /rest/v1/profiles?select=id,display_name,locale,avatar_path,created_at,updated_at
Authorization: Bearer <access_token>
```

RLS ограничивает строки собственным профилем и профилями участников общих кампаний. ACL позволяет читать таблицу и изменять только `display_name`, `locale`, `avatar_path`.

### Обновить профиль

```http
PATCH /rest/v1/profiles?id=eq.<uid>
Content-Type: application/json
Prefer: return=representation

{ "display_name": "Имя", "locale": "ru" }
```

## 4. Кампании

### Список активных кампаний

```http
GET /rest/v1/campaigns?select=id,owner_id,title,summary,description,status,created_at,updated_at,archived_at&order=updated_at.desc&archived_at=is.null
```

RLS возвращает только кампании активного членства. Архивные кампании исключаются фильтром клиента; физическое удаление не предоставляется.

### Создание

```http
POST /rest/v1/rpc/create_campaign
{ "p_title": "Название", "p_summary": "Кратко", "p_description": "..." }
```

SQL: `create_campaign(text,text,text) returns public.campaigns`. Функция создаёт кампанию, членство владельца, настройки и запись аудита.

### Чтение и редактирование

```http
GET /rest/v1/campaigns?id=eq.<campaign_id>&select=id,owner_id,title,summary,description,status,created_at,updated_at,archived_at

PATCH /rest/v1/campaigns?id=eq.<campaign_id>
Prefer: return=representation

{ "title": "Новое название", "summary": "Кратко", "description": "Описание" }
```

ACL ограничивает изменение колонками `title`, `summary`, `description`; RLS проверяет `campaign.edit`.

### Архивирование

```http
POST /rest/v1/rpc/archive_campaign
{ "p_campaign_id": "<uuid>" }
```

Только роль с `campaign.archive`. Архивирование обратимо по модели данных, физическое удаление не выполняется.

## 5. Участники

### Список участников

```http
GET /rest/v1/campaign_members?campaign_id=eq.<id>&removed_at=is.null&select=campaign_id,user_id,role,joined_at,invited_by
GET /rest/v1/profiles?id=in.("<user-uuid>",...)&select=id,display_name,avatar_path
```

Клиент выполняет два запроса: членства, затем минимальные публичные поля профилей. RLS разрешает читать участников кампании и профили пользователей, состоящих в общей кампании.

### Смена роли

```http
POST /rest/v1/rpc/change_member_role
{ "p_campaign_id": "<uuid>", "p_user_id": "<uuid>", "p_role": "gm" }
```

Только владелец. Роль `owner` нельзя назначить этой функцией.

### Удаление участника

```http
POST /rest/v1/rpc/remove_campaign_member
{ "p_campaign_id": "<uuid>", "p_user_id": "<uuid>" }
```

Владелец может удалить GM/игрока; GM — игрока. Владелец не удаляется. Удаление — soft removal через `removed_at`.

### Передача владения

```http
POST /rest/v1/rpc/transfer_campaign_ownership
{ "p_campaign_id": "<uuid>", "p_new_owner_id": "<uuid>" }
```

SQL-функция существует, но UI передачи владения в GE-015.4 не реализован.

## 6. Приглашения

### Создание

```http
POST /rest/v1/rpc/create_campaign_invitation
{ "p_campaign_id": "<uuid>", "p_role": "player", "p_expires_in": "7 days", "p_max_uses": 1 }
```

Роль `owner` запрещена; GM может приглашать игроков, но только владелец может выдавать приглашение с ролью GM. Код показывается один раз, в БД хранится SHA-256 hash.

Клиент в GE-015.4 предлагает срок 1, 7 или 30 дней и количество использований 1–1000.

### Список и отзыв

```http
GET /rest/v1/campaign_invitations?campaign_id=eq.<id>&select=id,campaign_id,created_by,role,expires_at,max_uses,used_count,revoked_at,created_at&order=created_at.desc

POST /rest/v1/rpc/revoke_campaign_invitation
{ "p_invitation_id": "<uuid>" }
```

`token_hash` не доступен клиенту. Список содержит только безопасные метаданные.

### Погашение

```http
POST /rest/v1/rpc/redeem_campaign_invitation
{ "p_code": "K7M2P9QX4T" }
```

Код нормализуется SQL-функцией; интерфейс приводит к верхнему регистру и удаляет пробелы/дефисы, проверяет 10 символов из Crockford-подобного алфавита. Ошибки неверного, просроченного, отозванного или исчерпанного приглашения показываются единым сообщением.

## 7. Граница безопасности

Клиентский интерфейс не является границей прав. Все операции проверяются существующими RLS/ACL и `SECURITY DEFINER` RPC. UI может показывать действие, которое сервер отклонит для роли без разрешения; успешность операции всегда определяется ответом сервера. Не передавать `owner_id`, `status`, `archived_at`, `token_hash` или `updated_by` в клиентские PATCH.

## 8. Статус проверки

- SQL-сигнатуры и ключевые ACL сверены с миграциями 0001–0009.
- GE-013 проверил ограниченный набор реальных локальных Auth/PostgREST/RPC сценариев.
- GE-014 read-only audit проверил эффективные ACL и allowlists.
- GE-015.4 API wrappers: 35/35 unit tests PASS по пользовательскому выводу; основной сценарий двух аккаунтов подтверждён пользователем.\n- GE-015.5: добавлена клиентская обёртка has_campaign_permission; её новый unit test и runtime-вызов ожидают проверки.
- Не проверены полностью: все RPC сценарии, большие выборки/пагинация, rate limiting, production HTTPS/redirects, полный password recovery flow и relationship embedding.
