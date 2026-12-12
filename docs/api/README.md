# API версии 2

| Поле | Значение |
|---|---|
| Статус | `draft` — предварительная карта API; не является полностью проверенным контрактом |
| Транспорт | HTTPS, JSON |
| Основа | Supabase Auth + PostgREST + RPC |
| Схема PostgREST | `public` (внутренняя `app` не публикуется) |
| Источник проверки | миграции `0001`–`0009`, GE-013/GE-014 local evidence |

> Важно: этот документ частично сверён с SQL и эффективными ACL, но не вся поверхность REST/RPC прошла runtime-проверку. Проверенный набор сценариев GE-013 не равен полной проверке API. Перед использованием конкретного запроса в UI сверяйте сигнатуру, разрешённые колонки и тесты.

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

Точный Auth flow, redirect URLs, подтверждение email и refresh lifecycle должны быть проверены в GE-015.3 для целевого режима развёртывания. Локальная конфигурация сейчас использует `site_url=http://127.0.0.1:5173`, email confirmations выключены.

## 3. Профили

### Получить профиль текущего пользователя

```http
GET /rest/v1/profiles?select=id,display_name,locale,avatar_path,created_at,updated_at
Authorization: Bearer <access_token>
```

RLS ограничивает строки собственным профилем и профилями участников общих кампаний. ACL позволяет читать таблицу и изменять только `display_name`, `locale`, `avatar_path`. Не передавать поля аудита при PATCH.

### Обновить профиль

```http
PATCH /rest/v1/profiles?id=eq.<uid>
Content-Type: application/json
Prefer: return=representation

{ "display_name": "Имя", "locale": "ru" }
```

Проверка чужого профиля — RLS. Нулевое число строк не всегда является ошибкой HTTP; UI должен отдельно проверить результат.

## 4. Кампании

### Список

```http
GET /rest/v1/campaigns?select=id,title,summary,status,created_at,updated_at,archived_at&order=updated_at.desc
```

RLS возвращает только кампании активного членства. Фильтр `archived_at=is.null` следует применять, если экран показывает только текущие кампании; архив можно вывести отдельным представлением.

### Создание

```http
POST /rest/v1/rpc/create_campaign
Content-Type: application/json

{ "p_title": "Название", "p_summary": "Кратко", "p_description": "..." }
```

Сигнатура SQL: `create_campaign(text, text, text) returns public.campaigns`. Функция создаёт кампанию со статусом `active`, членство владельца и настройки, а также запись аудита. Ответ — составной объект строки кампании; клиенту следует использовать только необходимые поля.

### Редактирование

```http
PATCH /rest/v1/campaigns?id=eq.<campaign_id>
Content-Type: application/json
Prefer: return=representation

{ "title": "Новое название" }
```

ACL ограничивает обновление колонками `title`, `summary`, `description`; RLS проверяет право `campaign.edit`. `owner_id`, `status`, `archived_at` прямым PATCH не изменяются.

### Архивирование

```http
POST /rest/v1/rpc/archive_campaign
{ "p_campaign_id": "<uuid>" }
```

Сигнатура возвращает `public.campaigns`. Проверять итоговую строку/состояние; runtime-сценарий вне закрытого объёма GE-013 не считать проверенным без отдельного теста.

## 5. Участники

### Список активных участников

```http
GET /rest/v1/campaign_members?campaign_id=eq.<id>&removed_at=is.null&select=campaign_id,user_id,role,joined_at,invited_by
```

RLS ограничивает видимость членами кампании; ACL только на чтение. Для отображения имён участников потребуется отдельный запрос к `profiles` или подтверждённый relationship select после проверки PostgREST FK embedding.

### Смена роли

```http
POST /rest/v1/rpc/change_member_role
{ "p_campaign_id": "<uuid>", "p_user_id": "<uuid>", "p_role": "gm" }
```

Только владелец; передача роли `owner` запрещена — для неё отдельная функция передачи владения.

### Удаление участника

```http
POST /rest/v1/rpc/remove_campaign_member
{ "p_campaign_id": "<uuid>", "p_user_id": "<uuid>" }
```

Владелец может удалить GM/игрока; GM — игрока. Владельца удалить нельзя.

### Передача владения

```http
POST /rest/v1/rpc/transfer_campaign_ownership
{ "p_campaign_id": "<uuid>", "p_new_owner_id": "<uuid>" }
```

Функция требует право управления ролями и нового владельца среди активных участников. Перед использованием из UI нужна отдельная runtime-проверка позитивного и негативного сценариев.

## 6. Приглашения

### Создание

```http
POST /rest/v1/rpc/create_campaign_invitation
{ "p_campaign_id": "<uuid>", "p_role": "player", "p_expires_in": "7 days", "p_max_uses": 1 }
```

Сигнатура: `create_campaign_invitation(uuid, campaign_role, interval, integer)`. Ответ: `invitation_id`, `code`, `expires_at`. Код показывается создателю один раз; в БД хранится SHA-256 hash. Роль `owner` запрещена; приглашать GM может только владелец. `expires_in` должен быть положительным конечным интервалом, `max_uses` — 1..1000.

### Список приглашений

```http
GET /rest/v1/campaign_invitations?campaign_id=eq.<id>&select=id,campaign_id,created_by,role,expires_at,max_uses,used_count,revoked_at,created_at&order=created_at.desc
```

ACL выдаёт только перечисленные безопасные колонки; `token_hash` недоступен. Для фильтра активных приглашений UI должен учитывать одновременно `revoked_at is null`, `expires_at > now()` и `used_count < max_uses`. Фактическое чтение через PostgREST требует отдельного runtime smoke test.

### Отзыв

```http
POST /rest/v1/rpc/revoke_campaign_invitation
{ "p_invitation_id": "<uuid>" }
```

### Погашение кода

```http
POST /rest/v1/rpc/redeem_campaign_invitation
{ "p_code": "K7M2P9QX4T" }
```

Возвращает `campaign_id` и `role`. Код нормализуется SQL-функцией; UI не должен менять регистр/удалять символы иначе, чем указано в API contract. Ошибки неверного, просроченного, отозванного или исчерпанного приглашения показывать единым безопасным сообщением.

## 7. Настройки кампании

### Получение

```http
GET /rest/v1/campaign_settings?campaign_id=eq.<id>&select=campaign_id,settings,version,updated_at
```

### Изменение

```http
PATCH /rest/v1/campaign_settings?campaign_id=eq.<id>
Content-Type: application/json
Prefer: return=representation

{ "settings": { "optionalRules": [] } }
```

После миграции 0009 ACL разрешает authenticated обновлять только `settings`; не передавать `updated_by` — клиент не назначает автора изменения. RLS требует `campaign.settings.edit`. Версия и время обновляются триггером.

## 8. Журнал действий

```http
GET /rest/v1/audit_log?campaign_id=eq.<id>&select=id,campaign_id,actor_id,action,entity_type,entity_id,details,created_at&order=created_at.desc&limit=50
```

RLS требует `audit.view`; ACL только чтение. Не считать все типы событий или фильтры подтверждёнными UI-контрактом до отдельной проверки.

## 9. Обработка ошибок

| Ситуация | UX |
|---|---|
| Нет/истекла сессия | предложить повторный вход после одного refresh |
| Нет прав | «Недостаточно прав для этого действия.» |
| Нет доступных строк | показать empty state, не маскировать как ошибку |
| Код приглашения неверен/истёк/отозван/исчерпан | «Код не подходит или устарел.» |
| Кампания архивирована | «Кампания в архиве.» |
| Сеть недоступна | «Нет связи с сервером. Повторите позже.» |
| Ошибка сервера | безопасное сообщение + технический request id, если доступен |

Не логировать секреты и персональные данные. Детали SQL и stack trace — только в локальном режиме разработки и с редактированием чувствительных полей.

## 10. Статус проверки

- SQL-сигнатуры и ключевые ACL сверены с миграциями 0001–0009.
- GE-013 проверил ограниченный набор реальных локальных Auth/PostgREST/RPC сценариев.
- GE-014 read-only audit проверил эффективные ACL и allowlists.
- Не проверены полностью: весь OpenAPI, все RPC, relationship embedding, пагинация больших выборок, rate limiting, production HTTPS/redirects, полный password recovery flow.
- Этот документ остаётся draft до завершения адресных API smoke tests в GE-015.3/015.4.

## 11. Версионирование

Публичный API определяется SQL-миграциями, ACL и конфигурацией PostgREST. Изменения схемы — append-only миграции. Сначала добавлять совместимый контракт, затем переводить клиент, и только после этого удалять устаревшие поля отдельной миграцией.
