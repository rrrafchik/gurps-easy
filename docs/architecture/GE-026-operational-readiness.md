# GE-026 — эксплуатационная готовность и переносимость

**Статус:** документационный и проверочный baseline подготовлен; production deployment и реальное восстановление не подтверждены.  
**Дата:** 2026-12-23  
**Ветка:** development  
**Отправная точка:** GE-021–GE-025 реализованы в согласованном объёме; миграции 0001–0026; локальный Supabase CLI stack пользователя запущен, миграции 0001–0026 применены.

## 1. Назначение

Подготовить проект к безопасной эксплуатации и последующему самостоятельному развёртыванию на сервере, не привязываясь к обязательному зарубежному облаку. Первый результат GE-026 — достоверная эксплуатационная документация и воспроизводимый локальный preflight. Реальное production-развёртывание, резервное копирование и восстановление остаются отдельными проверяемыми подэтапами; нельзя заявлять их готовыми только на основании инструкций.

## 2. Согласованные рамки

- Supabase + PostgreSQL остаются единственным backend.
- Схема меняется только append-only миграциями.
- Никаких production секретов в Git, браузерном config или отчётах.
- Не выполнять reset/drop/restore на пользовательской базе в рамках preflight.
- Не менять main.
- Не добавлять Docker Compose self-host bundle или новые зависимости без отдельной оценки совместимости и объёма.
- Node.js используется для статического сервера фронтенда; локальный Supabase управляется Supabase CLI/Docker.

## 3. Текущее фактическое состояние

### Подтверждено
- Клиент v2 — нативные HTML/CSS/ES modules без сборщика.
- Локальный запуск клиента через Node-based http-server ранее подтверждён пользователем: npx --yes http-server app -p 5173.
- Локальный Supabase CLI stack пользователя работал на 127.0.0.1; миграции 0001–0026 совпали между локальными файлами и Local DB (пользовательский вывод 2026-12-23).
- CI запускает JS проверки, миграции и SQL regression suite.

### Не подтверждено
- Развёртывание на чистом Linux сервере.
- Production HTTPS, домен, reverse proxy, SMTP, redirect URLs и защита секретов.
- Backup/restore полного self-hosted Supabase deployment.
- Восстановление Storage object files (Storage сейчас выключен в supabase/config.toml).
- Нагрузочное тестирование, мониторинг, обновление и откат инфраструктуры.

## 4. Локальный preflight (без изменения данных)

Из корня репозитория в PowerShell:

    node --version
    npx --version
    npx supabase --version
    npx supabase status
    npx supabase migration list

Ожидание:
- локальный stack имеет статус running;
- для каждой миграции в диапазоне 0001–0026 значения Local и Local DB совпадают;
- не требуется supabase db reset.

Во втором окне PowerShell запустить frontend:

    npx --yes http-server app -p 5173

Открыть http://127.0.0.1:5173. Это только статический сервер: он не запускает и не заменяет Supabase.

## 5. Конфигурация клиента и секреты

- app/config.mjs — локальный файл конфигурации, должен содержать только Supabase URL и публичный publishable/anon key.
- Service-role/secret key, пароль БД, JWT secret, SMTP password и private signing keys не должны попадать в браузер, Git или скриншоты.
- Для production нельзя использовать локальные ключи/URL.
- Redirect URLs в Supabase Auth должны точно соответствовать production origin и разрешённым recovery/callback маршрутам.
- Production должен использовать HTTPS. HTTP допустим только для loopback/local development.
- Не отправлять в поддержку полный вывод supabase status, если он содержит ключи; перед отправкой редактировать значения ключей.

## 6. Миграции и обновление

Безопасный общий порядок обновления:

1. Сделать backup до обновления.
2. Зафиксировать текущий commit/tag и версию Supabase CLI/платформы.
3. Проверить доступность backup и свободное место.
4. Применить миграции штатным способом в staging.
5. Выполнить SQL regression suite на отдельной тестовой БД и smoke tests на staging.
6. Только после проверки применить миграции в production.
7. Проверить health/auth/read/write сценарии и сохранить deployment log.

Нельзя применять supabase db reset к production или к локальной БД с нужными тестовыми данными. Миграции append-only; не редактировать уже применённые файлы.

## 7. Backup/restore — обязательные требования перед production

До production нужно отдельно спроектировать и испытать:
- согласованный PostgreSQL backup с ролями/глобальными объектами и базой;
- backup Supabase Auth данных и связанных конфигураций;
- backup Storage object files (если Storage включён), а не только metadata в БД;
- безопасное хранение зашифрованных копий вне сервера;
- retention policy и проверку целостности;
- RPO/RTO, частоту backup и ответственного;
- восстановление на чистое отдельное окружение;
- проверку пользователей, кампаний, персонажей, материалов и прав после restore;
- документированный rollback/update procedure.

Нельзя считать обычный pg_dump полной резервной копией self-hosted Supabase: он не копирует внешние файлы Storage и сам по себе не описывает секреты/конфигурацию deployment. Не выполнять restore поверх действующей базы без отдельного подтверждённого плана.

## 7.1 Локальный backup PostgreSQL

Добавлен вспомогательный скрипт `scripts/backup-local-supabase.ps1`. Он предназначен для локального Supabase CLI stack на Windows/PowerShell и не требует остановки приложения:

```powershell
.\scripts\backup-local-supabase.ps1
```

По умолчанию скрипт ожидает контейнер `supabase_db_gurps-easy`. Если имя контейнера отличается:

```powershell
.\scripts\backup-local-supabase.ps1 -ContainerName "ИМЯ_POSTGRES_CONTAINER"
```

Скрипт:
- проверяет доступность Docker и состояние PostgreSQL container;
- создаёт custom-format `pg_dump` базы `postgres` (включая таблицы Supabase Auth);
- отдельно сохраняет определения глобальных ролей без password hashes;
- проверяет архив через `pg_restore --list`;
- записывает `manifest.json` с commit SHA, размерами и SHA-256 файлов;
- кладёт результат в уникальную папку `backups/gurps-easy-<UTC timestamp>`;
- удаляет временные файлы внутри контейнера.

Проверка уже созданного архива:
```powershell
.\scripts\verify-local-supabase-backup.ps1 -BackupDirectory ".\backups\gurps-easy-YYYYMMDD-HHMMSS-XXXXXXXX"
```
Verifier проверяет manifest, размеры, SHA-256 и читаемость custom archive через `pg_restore --list`. Он не выполняет restore и не подтверждает, что полный restore пройдёт успешно.

Папка `backups/` исключена из Git. Backup содержит персональные данные учётных записей и кампаний: хранить его приватно, желательно дополнительно шифровать и копировать на отдельный носитель/сервер. Скрипт не копирует deployment secrets, конфигурацию Docker/Supabase и внешние Storage files. Storage в текущем локальном config выключен; при его включении потребуется отдельное резервирование файлов.

**Ограничение:** это создание и проверка архива, а не проверенная процедура восстановления. Не запускать restore поверх рабочей БД. Restore drill должен выполняться отдельно в чистом совместимом окружении по отдельному сценарию.

## 8. Сценарии проверки GE-026

### A. Локальный preflight
- [ ] node --version, npx --version, npx supabase --version доступны.
- [ ] npx supabase status показывает локальный stack running.
- [ ] npx supabase migration list показывает совпадение 0001–0026.
- [ ] npx --yes http-server app -p 5173 обслуживает клиент.
- [ ] В браузере открывается http://127.0.0.1:5173; Auth/REST запросы идут на локальный Supabase.
- [ ] В DevTools нет production URL и service-role/secret key.

### B. Чистое развёртывание (пока не выполнено)
- [ ] Поднять отдельное staging окружение с поддерживаемой версией Supabase.
- [ ] Применить миграции с пустой БД.
- [ ] Создать пользователя, кампанию, персонажа, материал и инвентарь.
- [ ] Проверить owner/GM/player доступы и запреты.
- [ ] Проверить recovery email и production redirect URLs.
- [ ] Проверить HTTPS, reverse proxy, restart after reboot и логи.

### C. Backup/restore drill (пока не выполнен)
- [x] Добавлен скрипт локального PostgreSQL backup с manifest и SHA-256; выполнение скрипта в окружении пользователя ещё не подтверждено.
- [ ] Создать backup на отдельном тестовом окружении и проверить restore.
- [ ] Проверить checksum/размер/успешное завершение.
- [ ] Восстановить в отдельное чистое окружение, не поверх источника.
- [ ] Сверить Auth users, кампании, участников, персонажей, состояния, сессии, броски, материалы, инвентарь и ACL.
- [ ] Если Storage включён — восстановить object files и проверить ссылки.
- [ ] Зафиксировать фактические RPO/RTO и пробелы.

## 9. Критерии готовности

GE-026 documentation/preflight:
- инструкции соответствуют текущей Node.js/Supabase структуре;
- локальные команды не требуют Python;
- чётко разделены подтверждённые возможности и непроверенная production эксплуатация;
- описаны секреты, миграции, backup/restore ограничения и тестовые сценарии;
- проект не обещает self-host readiness до реального staging и restore drill.

Полная production readiness не объявляется закрытой до выполнения B и C.

## 10. Журнал разработки

### 2026-12-23
- Исправлена устаревшая инструкция frontend, которая предлагала Python, хотя пользователь запускает приложение через Node-based http-server.
- Подготовлен этот operational baseline с точным статусом local Supabase и миграций.
- Production deployment и backup/restore не запускались и не заявляются как проверенные.
