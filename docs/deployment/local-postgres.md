# Локальный PostgreSQL для разработки и тестов

Документ описывает, как поднять PostgreSQL для проверки миграций `supabase/migrations` без Docker, Supabase CLI и прав администратора. Схема проекта рассчитана на Supabase, поэтому локально используется обычный PostgreSQL 16 с тонкой прослойкой совместимости.

| Параметр | Значение |
|---|---|
| Версия | PostgreSQL 16.10 (переносимые бинарники EDB для Windows x64) |
| Каталог установки | `%LOCALAPPDATA%\gurps-easy-dev\pgsql` |
| Каталог данных | `%LOCALAPPDATA%\gurps-easy-dev\pgdata` |
| Порт | `55432` (не конфликтует с типовым `5432` Supabase CLI) |
| Аутентификация | `trust` только для `127.0.0.1` |
| База разработки | `gurps_easy_dev` |
| Тестовая база | `gurps_easy_test` (пересоздаётся при каждом прогоне) |

## 1. Зачем отдельный кластер

- Миграции должны проверяться до попадания в облачный Supabase.
- Тесты RLS требуют реального PostgreSQL: политики, `security definer` и `set role` нельзя проверить на SQLite.
- Ставить системный PostgreSQL и получать права администратора не требуется: бинарники работают из пользовательского каталога.

## 2. Установка бинарников

1. Скачать архив «Windows x86-64 binaries» для PostgreSQL 16 с сайта EDB (`https://www.enterprisedb.com/download-postgresql-binaries`).
2. Распаковать содержимое архива (каталог `pgsql`) в `%LOCALAPPDATA%\gurps-easy-dev\pgsql` так, чтобы существовал путь `...\gurps-easy-dev\pgsql\bin\pg_ctl.exe`.
3. Проверить, что в `bin` есть `initdb.exe`, `pg_ctl.exe`, `psql.exe`.

Архив и кластер лежат вне репозитория, поэтому в git не попадают. Каталог `pgsql` целиком управляется вручную; удаление каталога `gurps-easy-dev` полностью убирает локальную установку.

## 3. Быстрый старт

Все команды выполняются из корня репозитория. В PowerShell политика выполнения может блокировать `.ps1`, поэтому скрипты запускаются так:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 init
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 start
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 status
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 psql
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 stop
```

| Команда | Действие |
|---|---|
| `init` | `initdb` в `pgdata`, если кластер ещё не создан (идемпотентно) |
| `start` | запуск сервера, создание базы `gurps_easy_dev`, если её нет |
| `status` | состояние сервера и путь к данным |
| `psql` | интерактивный `psql` к `gurps_easy_dev` |
| `stop` | корректная остановка (`-m fast`) |
| `reset` | удаление кластера (только при остановленном сервере) |

Параметры `-Port`, `-Root`, `-DevDatabase` позволяют поднять кластер в другом месте и на другом порту.

## 4. Проверка миграций и тесты

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File supabase\tests\run-tests.ps1
```

Скрипт:

1. Проверяет имя базы: разрешены только `gurps_easy_test` и `gurps_easy_test_<суффикс>`; `postgres`, `template0`, `template1`, `gurps_easy_dev` и произвольные имена отклоняются без выполнения `drop database`.
2. Пересоздаёт разрешённую тестовую базу.
3. Применяет `supabase/tests/bootstrap.sql` — заглушки `auth.users`, `auth.uid()`, ролей `anon`, `authenticated`, `service_role` и схемы `tests` с функциями `assert` / `assert_raises`.
4. Применяет миграции из `supabase/migrations` в порядке имён файлов.
5. Выполняет SQL-тесты `01_schema.sql`, `02_functions.sql`, `03_rls.sql`.

`assert_raises(sql, sqlstate, message)` сверяет ожидаемый `SQLSTATE`, поэтому тест не проходит на посторонней ошибке. Каждый тестовый файл выполняется в транзакции `begin … rollback`, поэтому база не загрязняется и тесты можно запускать повторно. Прогон завершается ошибкой (код возврата `1`), если любой `assert` не выполнен.

Параметры `-PsqlPath`, `-PgHost`, `-Port`, `-PgUser`, `-Database` позволяют направить прогон на другой кластер. Защита имени базы общая для `run-tests.ps1` и `concurrency.ps1` (`supabase/tests/common.ps1`).

### 4.1. Конкурентные проверки

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File supabase\tests\concurrency.ps1
```

Скрипт пересоздаёт отдельную базу `gurps_easy_test_conc`, применяет миграции и запускает несколько независимых процессов `psql` одновременно. Каждая сессия работает в собственной транзакции и удерживает блокировки через `pg_sleep`, поэтому проверяются реальные блокировки PostgreSQL, а не последовательные вызовы. Параметр `-Database` подчиняется тому же ограничению имён.

## 5. Что именно проверяется

| Файл | Покрытие |
|---|---|
| `01_schema.sql` | типы, 8 таблиц, триггеры `updated_at` и `handle_new_user`, ограничения длины и уникальности владельца, версия настроек, матрица прав |
| `02_functions.sql` | `create_campaign`, приглашения (матрица ролей, выпуск, погашение, лимит, срок, отзыв), смена роли, передача владения, удаление участника, повторное вступление, архив, записи аудита |
| `03_rls.sql` | изоляция постороннего, права игрока, права владельца, недоступность внутренних функций схемы `app` и `token_hash`, обход RLS для `service_role`, запрет доступа `anon` |
| `concurrency.ps1` | лимит `max_uses` при параллельном погашении, погашение против отзыва и архивирования, повторное погашение, смена роли против удаления, встречная передача владения |

## 6. Отличия от Supabase Cloud

| Возможность | Локально | В Supabase |
|---|---|---|
| `auth.users`, `auth.uid()` | заглушки из `bootstrap.sql` | реальные Auth-таблицы и JWT |
| RLS-контекст | `set_config('request.jwt.claims', …)` и `set local role` | тот же механизм от GoTrue/PostgREST |
| Storage, Realtime, Edge Functions | отсутствуют | доступны |
| Секретный ключ | не нужен | `SUPABASE_SERVICE_ROLE_KEY` |

Поэтому локальный прогон подтверждает схему, функции и политики, но не заменяет проверку на облачном проекте.

## 7. Известные нюансы

- Консоль Windows в кодировке CP866 может показывать русские сообщения `psql` искажённо — это косметика вывода, данные и результаты тестов корректны (UTF-8).
- Порт `55432` выбран, чтобы не пересекаться с `5432` и `54322`. Если порт занят, задайте другой через `-Port` и передайте его в `run-tests.ps1`.
- Аутентификация `trust` допустима только потому, что сервер слушает `127.0.0.1` и не выходит в сеть. Не переносите эти настройки на общий сервер.
- Кластер не является продакшеном и не содержит реальных данных; для резервных копий он не предназначен.

## 8. Результат проверки

| Дата | Версия | Итог |
|---|---|---|
| 2026-12-10 | PostgreSQL 16.10 | миграции `0001`–`0005` применились без ошибок, все SQL-проверки и конкурентные сценарии прошли |
| 2026-12-10 | PostgreSQL 16.10 | после исправлений аудита GE-004: `All database tests passed.`, `All concurrency tests passed.` |

Подробные результаты этапа — в `reports/2026-12-10-stage3-postgresql.md`. Результаты исправлений аудита — в `reports/2026-12-10-GE-004-R1-audit-fixes.md`.
