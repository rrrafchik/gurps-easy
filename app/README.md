# Frontend v2 — GURPS Easy

Текущий этап: GE-015.2 foundation. Приложение использует нативные ES modules, HTML и CSS без сборщика и сторонних зависимостей.

## Локальный запуск

Из корня репозитория:

```powershell
Copy-Item .\app\config.example.mjs .\app\config.mjs
# Отредактируйте app/config.mjs: укажите локальный Supabase URL и публичный publishable/anon key.
py -m http.server 5173 --directory app
```

Откройте `http://127.0.0.1:5173`. Не открывайте `index.html` через `file://`: браузерные ES modules требуют HTTP(S).

В конфигурации допускаются только:
- Supabase URL;
- публичный publishable/anon key.

Запрещено помещать в клиентскую конфигурацию service_role key, пароль БД, JWT или другие секреты. Файл `config.mjs` локальный и игнорируется Git.

## Тесты

Требуется Node.js 20+ (рекомендуется версия из корневого README). Из корня репозитория:

```powershell
node --test app/tests/*.test.mjs
```

Тесты используют встроенный Node.js test runner и не требуют npm install.

## Текущее ограничение

GE-015.2 пока предоставляет API transport и маршрутизацию, но не реализует регистрацию, login, refresh lifecycle, профиль или CRUD кампаний. Эти функции входят в GE-015.3/015.4.
