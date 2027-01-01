# Frontend v2 — GURPS Easy

Клиент v2: нативные ES modules, HTML и CSS без сборщика. Реализованы Auth, кампании, персонажи, игровые комнаты, броски, материалы и инвентарь в объёме GE-021–GE-025. Приложение использует нативные ES modules, HTML и CSS без сборщика и сторонних зависимостей.

## Локальный запуск

Из корня репозитория:

```powershell
Copy-Item .\app\config.example.mjs .\app\config.mjs
# Отредактируйте app/config.mjs: локальный Supabase URL и публичный publishable/anon key.
npx --yes http-server app -p 5173
```

Откройте `http://127.0.0.1:5173`. Не используйте `file://`: браузерные ES modules требуют HTTP(S).

В конфигурации допустимы только Supabase URL и публичный publishable/anon key. Service role key, пароль БД, JWT и другие секреты запрещены. Локальный `config.mjs` игнорируется Git.

## Возможности текущего этапа

- Регистрация, вход, выход и запрос восстановления пароля через Supabase Auth.
- Refresh-token lifecycle: access token в памяти, refresh token в localStorage.
- Single-flight refresh и однократный повтор защищённого запроса после HTTP 401.
- Сохранение refresh token при временной сетевой ошибке.
- Очистка локальной сессии при недействительном refresh token и при logout.
- Чтение и изменение только собственного профиля через PostgREST; разрешённые поля сверены с миграцией 0009.
- Русскоязычные формы и безопасное отображение пользовательского текста через DOM textContent.

## Тесты

Node.js test runner, без `npm install`:

```powershell
node --test app/tests/*.test.mjs
node --check app/src/main.mjs
node --check app/src/api/auth-api.mjs
node --check app/src/api/profile-api.mjs
node --check app/src/auth/session-manager.mjs
```

## Ограничения

Полная ручная приёмка GE-021–GE-025 описана в docs/testing/GE-021-025-manual-acceptance.md. Production email confirmation, redirect URLs и доставка recovery email зависят от конфигурации конкретного Supabase deployment. Self-host deployment и полный backup/restore пока не подтверждены; см. docs/architecture/GE-026-operational-readiness.md.


## Публикация на GitHub Pages

Публикация выполняется GitHub Actions из ветки `ge-027-11-global-library`. Сборщик не нужен: workflow берёт содержимое `app/`, создаёт временный `config.mjs` и публикует каталог как статический сайт.

Перед первым запуском в настройках репозитория откройте **Settings → Secrets and variables → Actions → Variables** и добавьте:

- `SUPABASE_URL` — URL тестового Supabase проекта;
- `SUPABASE_ANON_KEY` — публичный publishable/anon key этого проекта.

Это именно Variables, не Secrets: оба значения являются публичной конфигурацией браузерного клиента. Не добавляйте service_role key или пароль базы данных.

В **Settings → Pages → Build and deployment** выберите **Source: GitHub Actions**. После этого push в `ge-027-11-global-library` автоматически запускает проверку JavaScript, тесты и публикацию. Ручной запуск доступен через **Actions → Deploy GURPS Easy to GitHub Pages → Run workflow**.

Ожидаемый адрес проекта: `https://rrrafchik.github.io/gurps-easy/`.
