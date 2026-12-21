# GE-015 — архитектура фронтенда GURPS Easy 2

| Поле | Значение |
|---|---|
| Статус | GE-015.1–015.4 реализованы с указанными в этом документе проверками; GE-015.5 UI permission matrix покрыта unit tests, CI ещё ожидается |
| Дата актуализации | 2026-12-20 |
| Основа | ТЗ v2.0 §3, §5, §6, §8, §9, §13, §15; ADR-0002/0003; миграции 0001–0009 |

## 1. Назначение и границы

Документ фиксирует архитектуру и фактический статус клиентского приложения v2. Стек — нативные HTML, CSS, ES modules и прямой `fetch`; обязательных SDK, framework и build chain нет.

## 2. Утверждённые решения

- Supabase + PostgreSQL; PostgreSQL — источник истины (ADR-0002).
- Нативный JavaScript, HTML и CSS; прямые HTTP-запросы через `fetch`, без обязательного SDK/сборщика (ADR-0003).
- PostgREST публикует только `public`; схема `app` не публикуется.
- RLS, SQL-функции и ACL — окончательная граница авторизации.
- Service role key и серверные секреты никогда не попадают в браузер.
- Обычные коммиты и push в `development` разрешены; `main` остаётся стабильной.

## 3. Реализованная структура

```text
app/
  index.html
  config.example.mjs
  src/
    main.mjs
    api/
      http-client.mjs
      auth-api.mjs
      profile-api.mjs
    auth/
      session-manager.mjs
    core/router.mjs
    styles/
  tests/
```

Предметные каталоги создаются вместе с функцией. Будущий `packages/gurps-engine` остаётся отдельным модулем чистых функций GURPS 4e без DOM/API/DB.

## 4. HTTP и Auth API

Общий HTTP-клиент отвечает за `apikey`, bearer access token, JSON, 204, ошибки, timeout и AbortSignal. Auth API реализует:

- `POST /auth/v1/signup`
- `POST /auth/v1/token?grant_type=password`
- `POST /auth/v1/token?grant_type=refresh_token`
- `POST /auth/v1/logout`
- `GET /auth/v1/user`
- `POST /auth/v1/recover`
- `PUT /auth/v1/user` для смены пароля

Вызовы Auth выполняются без автоматической подстановки текущего bearer token; logout/user/password update передают access token явно.

## 5. Жизненный цикл сессии

- Access token хранится только в памяти.
- Refresh token сохраняется в `localStorage` под ключом `gurps-easy.auth.refresh-token`.
- На старте сессия восстанавливается обменом refresh token; сохранённый access token не используется.
- Параллельные refresh объединяются одним promise.
- Если refresh token уже был заменён конкурентным запросом, повторный refresh со старым токеном не запускается.
- HTTP 401 для защищённого запроса вызывает один refresh и не более одного повтора исходного запроса.
- Временная сетевая ошибка не удаляет refresh token.
- Недействительный refresh token очищает локальную сессию.
- Logout очищает локальное состояние даже при сетевой ошибке сервера.

**Риск:** localStorage доступен JavaScript и подвержен краже при XSS. Это компромисс текущей архитектуры, а не идеальная защита. Пользовательский текст вставляется через `textContent`; пароли и токены не выводятся в UI/логи. Multi-tab logout и CSP остаются отдельными задачами.

## 6. Профиль

PostgREST операции фильтруются по id текущего пользователя, полученному из Auth session. Чтение использует allowlist полей `id,display_name,locale,avatar_path,created_at,updated_at`. Изменение ограничено `display_name,locale,avatar_path`; серверная ACL миграции 0009 остаётся окончательной защитой.

## 7. Интерфейс и маршруты

Реализованы формы входа, регистрации, запроса восстановления, профиль и выход. Защищённый профиль требует локальную сессию; кампании/участники/приглашения пока заглушки и не являются готовыми функциями.

Маршрутизация — только UX, не security boundary. Все данные проверяются RLS/ACL на сервере.

## 8. Тестирование и критерии

GE-015.2 локально: 14/14 unit tests PASS; три `node --check` PASS; браузерная проверка не подтверждена.

GE-015.3 добавлены тесты Auth API, session manager и profile API. Их локальный результат ожидается; нельзя считать задачу протестированной до получения фактического вывода.

Обязательные сценарии GE-015.3:
- signup с сессией и без сессии (email confirmation);
- login: успех/неверные данные/rate limit/сетевая ошибка;
- восстановление сессии после перезагрузки;
- параллельный refresh (single-flight);
- ротация refresh token;
- invalid refresh очищает сессию, network failure сохраняет;
- HTTP 401: один refresh и один retry;
- logout очищает локальное состояние даже при отказе сети;
- профиль читает/меняет только разрешённые поля;
- отсутствующий профиль/пустой PATCH/ошибки RLS.

## 9. Открытые ограничения

- Экран callback и установки нового пароля после recovery link ещё не реализован.
- Email confirmation и redirect URL должны быть проверены на целевом Supabase deployment.
- Новый Auth UI не прошёл browser smoke test.
- Multi-tab synchronization, CSP и независимый security review не выполнены.
- API README остаётся draft; вся REST/RPC поверхность не подтверждена.

## 10. GE-015.5 — UX и permission-gated campaign UI

### Назначение и границы

Проверить, что браузерная навигация и действия для кампаний соответствуют уже утверждённой серверной role-permission matrix. Этап не меняет матрицу ролей, таблицы, RPC, серверные проверки или продуктовые возможности. Серверные ACL/RLS остаются окончательной границей доступа.

### Согласованная permission matrix

Основание — `supabase/migrations/0004_seed_permissions.sql` и существующие RPC allowlists:

| UI действие | Owner | GM | Player |
|---|---:|---:|---:|
| Просмотр основной навигации кампании и участников | Да | Да | Да |
| Изменение кампании | Да | Да | Нет |
| Архивирование кампании | Да | Нет | Нет |
| Просмотр/создание/отзыв приглашений | Да | Да | Нет |
| Выдать приглашение GM | Да | Нет | Нет |
| Менять роли участников | Да | Нет | Нет |
| Удалить GM/игрока из кампании | Да | Нет | Нет |
| Удалить игрока из кампании | Да | Да | Нет |
| Управлять записью владельца | Нет | Нет | Нет |

### Критерии готовности

- [x] Detail view показывает базовую навигацию всем членам, edit для owner/GM, archive для owner, invitation link для owner/GM.
- [x] Members view не показывает controls player; GM может удалить игрока, но не менять роль и не удалять GM/owner; owner может менять роль и удалять GM/player, но не управлять собой.
- [x] Invitation view отказывает player; GM может создавать приглашение только игроку; owner может назначать игрока или GM. Revoke только при соответствующем permission и активном коде.
- [x] Ошибка при проверке permissions закрывает соответствующий UI и показывает доступное сообщение ошибки; invitation renderer не оставляет необработанную ошибку маршрута.
- [x] Unit tests проверяют owner/GM/player ветки; серверная матрица остаётся покрыта SQL regression suite.
- [ ] Полный ручной браузерный role smoke test owner/GM/player не входит в эту unit-level приёмку и остаётся отдельной интеграционной проверкой.

### Реализация

- Расширены unit tests campaign detail, members и invitations по матрице owner/GM/player.
- Invitation renderer fail-closed при сетевой или иной ошибке `hasPermission`: показывает `role="alert"`, не отображает форму и ссылки управления.
- Это UI error-handling fix; никаких прав доступа на сервере не добавлено и не ослаблено.
