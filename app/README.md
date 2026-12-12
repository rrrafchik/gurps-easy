# Frontend v2 — GURPS Easy

Текущий этап: GE-015.3 — начальная реализация Auth, сессии и профиля. Приложение использует нативные ES modules, HTML и CSS без сборщика и сторонних зависимостей.

## Локальный запуск

Из корня репозитория:

```powershell
Copy-Item .\app\config.example.mjs .\app\config.mjs
# Отредактируйте app/config.mjs: локальный Supabase URL и публичный publishable/anon key.
py -m http.server 5173 --directory app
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

Код GE-015.3 опубликован, но новые тесты пока не подтверждены локальным запуском. Требуются Supabase Auth smoke tests: signup, login, current user/refresh, logout, recover и профиль. Production email confirmation, фактические redirect URLs и доставка recovery email зависят от конфигурации конкретного Supabase deployment. Экран установки нового пароля по recovery callback ещё не реализован.
