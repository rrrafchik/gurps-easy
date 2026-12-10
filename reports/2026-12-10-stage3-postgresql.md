# GE-004: схема PostgreSQL, RLS, функции и SQL-тесты

| Поле | Значение |
|---|---|
| Задача | GE-004 |
| Дата | 2026-12-10 |
| Исполнитель | OpenCode |
| Проверяющий | независимый аудитор (ChatGPT) — отчёт ещё не написан |
| Статус | `completed`, ожидает `audit_required` |
| Ветка | `development` |
| Исходный commit | `45b72ca146aded57a8204010b8930204f9a7ce55` |
| Итоговый commit | `c8a1c4447c8431152b276cc6b4096d3f3b01c0cc` |
| Diff | https://github.com/rrrafchik/gurps-easy/compare/45b72ca...c8a1c44 |

## Обязательные поля отчёта

| № | Поле | Значение |
|---|---|---|
| 1 | ID задачи | `GE-004` |
| 2 | Название | Схема PostgreSQL, RLS, функции и SQL-тесты версии 2 |
| 3 | Цель | Реализовать проверенную схему БД v2: миграции, RLS, серверные функции, тестовый стенд |
| 4 | Исходное ТЗ | ТЗ v2.0, этап 3 (база данных, RLS, тесты, отчётность) |
| 5 | Исходное состояние | Монорепозиторий с `legacy/`, архитектурой и ADR; SQL не исполнялся, тестовой БД не было |
| 6 | Что реализовано | 4 миграции, 12 функций, 6 триггеров, 15 политик RLS, 70 SQL-проверок, локальный стенд PostgreSQL |
| 7 | Архитектурные решения | См. раздел «Решения»; новых ADR не потребовалось, действуют 0002–0005 |
| 8 | Рассмотренные варианты | Локальный PostgreSQL против Docker/Supabase CLI; `pgcrypto` против ядра; `security definer` против прямых прав |
| 9 | Обоснование выбора | См. раздел «Обоснование» |
| 10 | Изменённые файлы | См. раздел «Файлы» (15 файлов) |
| 11 | Изменения БД и миграций | См. раздел «База данных» |
| 12 | Изменения API | 10 RPC-функций и 3 функции чтения, см. раздел «API» |
| 13 | Изменения UI | Нет, интерфейс не затрагивался |
| 14 | Unit-тесты | `legacy/`: 126 из 126 проходят; нового JS-кода на этом этапе нет |
| 15 | Integration-тесты | PostgreSQL 16.10: 70 из 70 SQL-проверок проходят |
| 16 | Security-тесты | 17 сценариев RLS из `docs/security/rls.md` покрыты, все проходят |
| 17 | Непройденные проверки | Нет; обнаруженные по ходу дефекты исправлены (см. раздел «Найденные и исправленные дефекты») |
| 18 | Ограничения | Проверка только на локальном PostgreSQL, не на облачном Supabase |
| 19 | Незакрытые задачи | Создание проекта Supabase, Auth-UI, CI, ограничение попыток ввода кода |
| 20 | Инструкция воспроизведения | См. раздел «Воспроизведение» |
| 21 | Репозиторий | https://github.com/rrrafchik/gurps-easy |
| 22 | Ветка | `development` |
| 23 | Исходный commit SHA | `45b72ca146aded57a8204010b8930204f9a7ce55` |
| 24 | Итоговый commit SHA | `c8a1c4447c8431152b276cc6b4096d3f3b01c0cc` |
| 25 | Ссылка на diff или PR | https://github.com/rrrafchik/gurps-easy/compare/45b72ca...c8a1c44 |
| 26 | Статус публикации | Опубликовано в `development`, отправлено на аудит |

## 1. Что сделано

| Артефакт | Содержимое |
|---|---|
| `supabase/migrations/0001_init.sql` | типы `campaign_role`, `campaign_status`, 8 таблиц, индексы, ограничения, триггеры `updated_at`, `bump_campaign_settings_version`, `handle_new_user` |
| `supabase/migrations/0002_functions.sql` | хеширование и генерация кодов, проверки доступа, 10 операционных функций, триггеры защиты владельца |
| `supabase/migrations/0003_rls.sql` | `enable row level security` для 8 таблиц, 15 политик, колоночные `grant`, ограничение `execute` |
| `supabase/migrations/0004_seed_permissions.sql` | 11 разрешений и матрица ролей `owner` / `gm` / `player` |
| `supabase/tests/bootstrap.sql` | заглушки `auth.users`, `auth.uid()`, ролей Supabase и помощников `tests.assert*` |
| `supabase/tests/fixtures.sql` | 5 пользователей, кампания, участник-игрок |
| `supabase/tests/01_schema.sql` | 11 проверок схемы и триггеров |
| `supabase/tests/02_functions.sql` | 29 проверок функций и приглашений |
| `supabase/tests/03_rls.sql` | 30 проверок изоляции и прав |
| `supabase/tests/run-tests.ps1` | пересоздание тестовой БД, миграции, прогон тестов |
| `scripts/dev-db.ps1` | управление локальным кластером: `init` / `start` / `stop` / `status` / `psql` / `reset` |
| `docs/deployment/local-postgres.md` | установка и эксплуатация локального стенда |
| `supabase/config.toml` | заготовка конфигурации Supabase CLI (не проверена практикой) |
| `.env.example` | шаблон переменных окружения без секретов |
| `.gitignore` | исключение `.env.*` с сохранением `.env.example` |

## 2. База данных

Созданы 8 таблиц: `profiles`, `campaigns`, `campaign_members`, `permissions`, `role_permissions`, `campaign_settings`, `campaign_invitations`, `audit_log`.

Ключевые ограничения:

- один владелец на кампанию: частичный уникальный индекс по `campaign_members(role) where role = 'owner'`;
- `title` ≤ 120 символов, `summary` ≤ 280 символов;
- `campaign_settings.version` увеличивается триггером при каждом изменении;
- `campaigns.owner_id` меняется только функцией передачи владения (триггер);
- строку владельца нельзя удалить или понизить (триггер);
- `token_hash` приглашения хранится как `sha256`, открытый код в БД не попадает.

Триггер `handle_new_user` создаёт профиль из `raw_user_meta_data.display_name` при регистрации в Supabase Auth.

## 3. API

Операционные функции `security definer` с проверкой `auth.uid()` и `set search_path = public, pg_temp`:

| Функция | Назначение |
|---|---|
| `create_campaign(title, summary, description)` | кампания, владелец, настройки, запись в журнал |
| `archive_campaign(campaign_id)` | перевод в архив |
| `create_campaign_invitation(campaign_id, role, expires_in, max_uses)` | выпуск кода, возврат кода один раз |
| `revoke_campaign_invitation(invitation_id)` | отзыв |
| `redeem_campaign_invitation(code)` | погашение кода |
| `change_member_role(campaign_id, user_id, role)` | смена роли |
| `remove_campaign_member(campaign_id, user_id)` | удаление участника |
| `transfer_campaign_ownership(campaign_id, new_owner_id)` | передача владения |

Функции чтения для политик: `is_campaign_member`, `has_campaign_permission`, `shares_campaign_with`. Служебные: `hash_invitation_code`, `generate_invitation_code`.

## 4. Решения

| Вопрос | Решение | Почему |
|---|---|---|
| Где проверять SQL | локальный PostgreSQL 16.10 из переносимых бинарников | нет прав администратора, нет Docker и Supabase CLI; настройка владельца |
| Расширения | без `pgcrypto` | `sha256()` и `gen_random_uuid()` входят в ядро PostgreSQL 13+ |
| Права на таблицы | RLS + узкие `grant`, операции только через функции | прямой `update` роли и `insert` кампании невозможны |
| Функции | `security definer` для операций | обход рекурсии RLS на `campaign_members` и единая проверка прав |
| `execute` | отозван у `public`, выдан `authenticated` и `service_role` | по умолчанию функции доступны `PUBLIC`, включая `anon` |

## 5. Найденные и исправленные дефекты

| Дефект | Исправление |
|---|---|
| Неоднозначность `role` в `redeem_campaign_invitation` (`returns table` против колонки) | `#variable_conflict use_column` |
| `service_role` не имел прав на таблицы и `sequences` | добавлены `grant all` для `service_role` |
| Функции были доступны `anon` через `PUBLIC` | `revoke execute ... from public`, выдача `authenticated` |
| Код ошибки `P0004` (`assert_failure`) не перехватывался `when others` в тестах | заменён на `P0001` |
| `psql \i fixtures.sql` не находил файл при абсолютном пути | прогон тестов из каталога `supabase/tests` |
| BOM в SQL-файлах ломал `\set` | файлы сохранены без BOM |

## 6. Тесты

Команда:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File supabase\tests\run-tests.ps1
```

Результат: `All database tests passed.`, код возврата `0`.

| Файл | Проверок | Покрытие |
|---|---|---|
| `01_schema.sql` | 11 | таблицы, типы, триггеры, ограничения длины, уникальность владельца, версия настроек, матрица прав |
| `02_functions.sql` | 29 | кампания, приглашения (лимит, срок, отзыв, повтор), роли, передача владения, удаление, архив, аудит |
| `03_rls.sql` | 30 | посторонний, игрок, владелец, мастер, `service_role`, `anon`, недоступность `token_hash` |
| **Итого** | **70** | |

Каждый файл выполняется в транзакции `begin … rollback`; при провале любого `assert` прогон завершается кодом `1`.

Сценарии RLS 1–17 из `docs/security/rls.md` покрыты, включая передачу владения, запрет удаления владельца, чтение журнала мастером и обход RLS для `service_role`.

## 7. Воспроизведение

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 init
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 start
powershell -NoProfile -ExecutionPolicy Bypass -File supabase\tests\run-tests.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 stop
```

Требуется только распакованный PostgreSQL 16 в `%LOCALAPPDATA%\gurps-easy-dev\pgsql` (см. `docs/deployment/local-postgres.md`).

## 8. Ограничения и риски

- Прогон выполнен на обычном PostgreSQL, а не на Supabase: Auth, Storage, Realtime и Edge Functions не проверялись.
- `supabase/config.toml` подготовлен, но Supabase CLI в этом окружении не запускался.
- Кластер использует `trust` на `127.0.0.1`; это допустимо только для локальной разработки.
- Приложение (`app/`) ещё не создано, поэтому end-to-end проверки через клиент отсутствуют.
- Ограничение попыток ввода кода и защита от перебора на уровне edge-функции не реализованы.

## 9. Незакрытые задачи

1. Создать проект Supabase и применить миграции в облаке.
2. Реализовать Auth-поток и клиентское приложение на нативном JavaScript.
3. Настроить CI: прогон SQL-тестов и тестов `legacy/`.
4. Добавить ограничение попыток погашения приглашения.
5. Подготовить сценарии для Storage (аватары) и Realtime по мере необходимости.

## 10. Состояние репозитория

- `legacy/` не изменялся: 126 из 126 тестов проходят.
- `main` не изменялся.
- Рабочее дерево после публикации чистое.
