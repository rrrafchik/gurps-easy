# API версии 2

| Поле | Значение |
|---|---|
| Статус | `draft` — проектирование |
| Транспорт | HTTPS, JSON |
| Основа | Supabase Auth + PostgREST + RPC |

## 1. Общие правила

- Базовый URL: `${SUPABASE_URL}`.
- Заголовки: `apikey: <anon key>`, `Authorization: Bearer <access_token>`.
- Идентификатор пользователя определяется по JWT; клиент его не передаёт.
- Ошибки PostgREST: `{ "code", "message", "details", "hint" }`.
- Клиент показывает понятное русское сообщение, но не раскрывает детали БД.
- Пагинация: `Range` / `limit` + `offset`, сортировка `order`.
- Все изменяющие операции — `POST/PATCH` с `Prefer: return=representation` при необходимости.

## 2. Аутентификация

| Действие | Запрос |
|---|---|
| Регистрация | `POST /auth/v1/signup` `{ email, password }` |
| Вход | `POST /auth/v1/token?grant_type=password` |
| Обновление токена | `POST /auth/v1/token?grant_type=refresh_token` |
| Выход | `POST /auth/v1/logout` |
| Текущий пользователь | `GET /auth/v1/user` |
| Восстановление пароля | `POST /auth/v1/recover` |
| Смена пароля | `PUT /auth/v1/user` |

Клиент хранит сессию в памяти и обновляет токен по истечении. Требования к паролю задаются настройками Supabase Auth.

## 3. Профили

### Получить свой профиль

```http
GET /rest/v1/profiles?id=eq.<uid>&select=id,display_name,locale,avatar_path
Authorization: Bearer <token>
```

### Обновить профиль

```http
PATCH /rest/v1/profiles?id=eq.<uid>
{ "display_name": "Имя", "locale": "ru" }
```

RLS не позволяет изменить чужой профиль; попытка вернёт `0` строк.

## 4. Кампании

### Список

```http
GET /rest/v1/campaigns?select=id,title,summary,status,updated_at&order=updated_at.desc
```

Возвращаются только кампании, где пользователь — участник.

### Создание

```http
POST /rest/v1/rpc/create_campaign
{ "p_title": "Название", "p_summary": "Кратко", "p_description": "..." }
```

Возвращает `{ id, title, status }`. Создаёт кампанию, членство владельца и настройки.

### Редактирование

```http
PATCH /rest/v1/campaigns?id=eq.<id>
{ "title": "Новое название" }
```

Требует права `campaign.edit`. `owner_id` неизменяем.

### Архив

```http
POST /rest/v1/rpc/archive_campaign
{ "p_campaign_id": "<uuid>" }
```

## 5. Участники

### Список

```http
GET /rest/v1/campaign_members?campaign_id=eq.<id>&removed_at=is.null&select=user_id,role,joined_at
```

### Смена роли (владелец)

```http
POST /rest/v1/rpc/change_member_role
{ "p_campaign_id": "<uuid>", "p_user_id": "<uuid>", "p_role": "gm" }
```

### Удаление участника

```http
POST /rest/v1/rpc/remove_campaign_member
{ "p_campaign_id": "<uuid>", "p_user_id": "<uuid>" }
```

### Передача владения

```http
POST /rest/v1/rpc/transfer_campaign_ownership
{ "p_campaign_id": "<uuid>", "p_new_owner_id": "<uuid>" }
```

## 6. Приглашения

### Создание

```http
POST /rest/v1/rpc/create_campaign_invitation
{ "p_campaign_id": "<uuid>", "p_role": "player", "p_expires_in": "7 days", "p_max_uses": 1 }
```

Ответ:

```json
{ "invitation_id": "...", "code": "K7M2P9QX4T", "expires_at": "..." }
```

Код показывается один раз и в БД не хранится.

### Список активных

```http
GET /rest/v1/campaign_invitations?campaign_id=eq.<id>&revoked_at=is.null&select=id,role,expires_at,used_count,max_uses
```

`token_hash` недоступен даже владельцу.

### Отзыв

```http
POST /rest/v1/rpc/revoke_campaign_invitation
{ "p_invitation_id": "<uuid>" }
```

### Присоединение по коду

```http
POST /rest/v1/rpc/redeem_campaign_invitation
{ "p_code": "k7m2p9qx4t" }
```

Ответ — `{ campaign_id, role }`. Код нормализуется: верхний регистр, без пробелов и дефисов.

## 7. Настройки кампании

```http
GET  /rest/v1/campaign_settings?campaign_id=eq.<id>&select=settings,version
PATCH /rest/v1/campaign_settings?campaign_id=eq.<id>
{ "settings": { "optionalRules": [] } }
```

Требует `campaign.settings.edit`. Версия увеличивается триггером.

## 8. Журнал

```http
GET /rest/v1/audit_log?campaign_id=eq.<id>&order=created_at.desc&limit=50
```

Требует `audit.view`.

## 9. Коды ошибок клиента

| Ситуация | Сообщение |
|---|---|
| Нет сессии | «Войдите, чтобы продолжить.» |
| Нет прав | «Недостаточно прав для этого действия.» |
| Код приглашения неверен | «Код не подходит или устарел.» |
| Кампания архивирована | «Кампания в архиве.» |
| Сеть недоступна | «Нет связи с сервером. Повторите позже.» |

Технические детали ошибок пишутся в консоль только в режиме разработки.

## 10. Версионирование

Публичный API — это контракт Supabase. Изменения схемы выполняются миграциями и не ломают существующие поля: сначала добавляем, потом переводим клиент, затем удаляем в отдельной миграции.
