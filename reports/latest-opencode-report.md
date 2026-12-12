# GE-015.3 — начальная реализация Auth, сессии и профиля

**Статус:** код и unit tests добавлены в `development`; локальные тесты и Supabase/browser smoke tests ожидают запуска в рабочей копии пользователя. Не является независимым аудитом.

## Исходное состояние

- Репозиторий: `rrrafchik/gurps-easy`
- Ветка: `development`
- Исходный HEAD: `8762c37b33d0a262f4a9e8805b0f1f5eb6ce9921`
- База: GE-015.2 foundation, 14/14 локальных unit tests и syntax checks подтверждены пользователем.
- Миграции БД не менялись; схема Auth/profile и ACL сверялись с опубликованными миграциями 0001–0003 и 0009.

## Реализовано

1. Auth API: signup, password login, refresh, logout, current user, recover password, update password.
2. Session manager: access token в памяти; refresh token в localStorage; восстановление через refresh при запуске.
3. Single-flight refresh: конкурентные refresh используют один promise; повторный запрос со старым refresh token после ротации не выполняется.
4. Защищённые запросы: HTTP 401 вызывает один refresh и максимум один повтор исходного запроса.
5. Сетевые ошибки refresh не удаляют сохранённый refresh token; недействительный refresh token очищает сессию.
6. Logout очищает локальную сессию даже при ошибке серверного запроса.
7. Profile API: фильтрация по id текущего пользователя; PATCH только display_name, locale, avatar_path.
8. UI: формы входа, регистрации, восстановления пароля, профиль и выход; пользовательские значения выводятся через DOM textContent.
9. Документация статуса и frontend architecture синхронизирована с опубликованным кодом.

## Изменённые и добавленные файлы

- `README.md`
- `app/README.md`
- `app/index.html`
- `app/src/main.mjs`
- `app/src/api/auth-api.mjs` (новый)
- `app/src/api/profile-api.mjs` (новый/обновлённый)
- `app/src/auth/session-manager.mjs` (новый)
- `app/src/styles/layout.css`
- `app/tests/auth-api.test.mjs` (новый)
- `app/tests/session-manager.test.mjs` (новый)
- `app/tests/profile-api.test.mjs` (новый/обновлённый)
- `docs/project-status.md`
- `docs/architecture/GE-015-frontend-architecture.md`
- `reports/latest-opencode-report.md`

## Проверки

| Проверка | Команда/источник | Результат |
|---|---|---|
| HEAD перед изменениями | GitHub branch API | PASS, `8762c37b33d0a262f4a9e8805b0f1f5eb6ce9921` |
| Auth endpoints и формы payload | чтение исходников клиента/миграций | сверено на уровне контракта; runtime не проверен |
| Profile allowlist | миграция 0009 | PASS на уровне исходников: display_name, locale, avatar_path |
| Unit tests GE-015.3 | `node --test app/tests/*.test.mjs` | NOT RUN локально — требуется запуск пользователем |
| Syntax checks | `node --check` для main/auth/profile/session | NOT RUN локально |
| Browser UI | ручная проверка в браузере | NOT RUN |
| Supabase Auth smoke tests | локальный Supabase | NOT RUN; требуется пользовательская локальная среда |

## Команды локальной проверки

Из корня репозитория после `git pull --ff-only origin development`:

```powershell
node --test app/tests/*.test.mjs
node --check app/src/main.mjs
node --check app/src/api/auth-api.mjs
node --check app/src/api/profile-api.mjs
node --check app/src/auth/session-manager.mjs
```

Запуск интерфейса (если конфигурация уже создана):

```powershell
py -m http.server 5173 --directory app
``

## Ограничения и риски

- Refresh token в localStorage доступен JavaScript и подвержен краже при XSS; это текущий архитектурный компромисс.
- Password recovery email зависит от SMTP/email provider и redirect allowlist конкретного Supabase deployment.
- Callback-экран установки нового пароля ещё не реализован; сейчас есть только запрос письма и API update password.
- Не реализована синхронизация logout между вкладками.
- Новый Auth UI не проверен в реальном браузере или локальном Supabase.
- Успешный signup может вернуть сессию или только пользователя — UI учитывает оба варианта, но оба сценария должны быть проверены на локальном Supabase.

## Результат

Начальный вертикальный срез GE-015.3 опубликован в `development`. Задача не считается завершённой до прохождения новых unit tests, локальных Auth smoke tests и браузерной проверки.

**Исходный commit:** `8762c37b33d0a262f4a9e8805b0f1f5eb6ce9921`.
