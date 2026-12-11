# GE-009-PREFLIGHT — Проверка готовности к Supabase Local

| Поле | Значение |
|---|---|
| ID задачи | `GE-009-PREFLIGHT` |
| Название | Проверка готовности к запуску локального Supabase Stack |
| Дата | 2026-12-11 |
| Ветка | `development` |
| HEAD при старте | `f75ac29b63971810ced13ec1b52d76eec4d32535` |
| Актуальный HEAD | `f75ac29b63971810ced13ec1b52d76eec4d32535` |
| Статус | `preflight_completed`, `blockers_found` |
| Изменённые файлы | только `reports/latest-opencode-report.md` |
| Изменения ОС, WSL, Docker, Supabase CLI, PostgreSQL | отсутствуют |
| Публикация | коммит `476b9dead3b79294f99efff581459e7592e8505a`; push в `origin/development` подтверждён |

## Краткое резюме

- Git синхронизирован: `HEAD = origin/development = f75ac29`, рабочее дерево чистое, fast-forward не потребовался.
- Аппаратная виртуализация доступна: firmware virtualization, SLAT и VM monitor extensions включены; гипервизор сейчас не запущен.
- WSL2 недоступен: компоненты `Microsoft-Windows-Subsystem-Linux`, `VirtualMachinePlatform`, Hyper-V и Hypervisor Platform отключены; Linux-дистрибутивов нет.
- Docker отсутствует полностью: нет Docker Desktop, Docker CLI, службы и запущенного Engine. `docker info` и тестовый контейнер не запускались.
- Supabase CLI отсутствует: команды `supabase start`, `supabase status`, `supabase stop` недоступны.
- Все проверенные порты свободны: `54321`–`54324`, `55432`, `55436`, а также `54320`, `54325`, `54329`, `8083`, `54327`, `54328`.
- Конфигурация `supabase/config.toml` присутствует, но не проверена установленным CLI. Наиболее вероятная несовместимость — `db.major_version = 16`; ключ `[db.migrations] enabled` не описан в актуальной документации CLI.
- **Supabase Local сейчас запустить нельзя.** Жёсткие блокеры: WSL2/VirtualMachinePlatform, Docker и Supabase CLI. Дополнительно требуется уточнить конфигурацию.

## 1. Синхронизация Git

Проверено:

```powershell
git rev-parse --abbrev-ref HEAD
git rev-parse HEAD
git status --short
git fetch origin
git rev-parse origin/development
git rev-list --count HEAD..origin/development
git rev-list --count origin/development..HEAD
```

Результат:

| Параметр | Значение |
|---|---|
| Ветка | `development` |
| HEAD до fetch | `f75ac29b63971810ced13ec1b52d76eec4d32535` |
| `origin/development` после fetch | `f75ac29b63971810ced13ec1b52d76eec4d32535` |
| Отставание | 0 |
| Опережение | 0 |
| Рабочее дерево | чистое |

Fast-forward не выполнялся, потому что локальная ветка уже совпадала с `origin/development`. Локальные изменения не затирались, `main` не изменялся.

## 2. ОС, железо и PowerShell

| Параметр | Значение |
|---|---|
| ОС | Майкрософт Windows 10 Pro |
| Версия | `10.0.19045` |
| Build | `19045` |
| Архитектура ОС | 64-разрядная |
| Тип системы | `x64-based PC` |
| CPU | `Intel(R) Core(TM) i5-9600K CPU @ 3.70GHz` |
| RAM | ≈ `15.95` ГБ |
| Свободно на `C:` | ≈ `78.89` ГБ |
| Свободно на `R:` | ≈ `556.79` ГБ |
| PowerShell | `5.1.19041.2673`, Desktop, CLR `4.0.30319.42000` |

Виртуализация:

| Проверка | Значение |
|---|---|
| `VirtualizationFirmwareEnabled` | `True` |
| `SecondLevelAddressTranslationExtensions` (SLAT) | `True` |
| `HyperVRequirementVMMonitorModeExtensions` | `True` |
| `HyperVisorPresent` | `False` |
| `systeminfo`: Virtualization Enabled In Firmware | `Yes` |

Вывод: процессор и прошивка поддерживают аппаратную виртуализацию; ограничение сейчас не в железе, а в отключённых компонентах Windows. Гипервизор не запущен, поэтому WSL2/Hyper-V контейнеры сейчас работать не могут.

## 3. WSL2 и Linux-дистрибутивы

Проверено:

```powershell
wsl --status
wsl --list --verbose
wsl --version
Get-CimInstance Win32_OptionalFeature -Filter "Name='...'"
```

Состояние компонентов Windows (`Win32_OptionalFeature.InstallState = 2` означает `Disabled`):

| Компонент | Состояние |
|---|---|
| `Microsoft-Windows-Subsystem-Linux` | Disabled (`2`) |
| `VirtualMachinePlatform` | Disabled (`2`) |
| `Microsoft-Hyper-V-All` | Disabled (`2`) |
| `Microsoft-Hyper-V-Hypervisor` | Disabled (`2`) |
| `Microsoft-Hyper-V-Services` | Disabled (`2`) |
| `HypervisorPlatform` | Disabled (`2`) |
| `Containers` | Disabled (`2`) |

Фактические результаты команд:

| Команда | Результат |
|---|---|
| `wsl --status` | пустой вывод, exit code `50` |
| `wsl --list --verbose` | exit code `1`, выводится справка `wsl.exe` (опция не поддерживается этой версией) |
| `wsl --version` | exit code `1`, выводится справка `wsl.exe` |
| `wsl.exe` | `C:\Windows\system32\wsl.exe`, версия файла `10.0.19041.2311` |
| Реестр `HKCU\Software\Microsoft\Windows\CurrentVersion\Lxss` | отсутствует |

Вывод: WSL2 не установлен/не включён, доступных Linux-дистрибутивов нет. `wsl.exe` — старая встроенная версия Windows 10, которая ещё не умеет `--status`/`--version`.

## 4. Docker

Проверено:

```powershell
Get-Command docker
docker --version
docker compose version
Test-Path 'C:\Program Files\Docker\...'
Get-Service -Name 'com.docker.service'
Get-Service -Name '*docker*'
Get-Process -Name 'Docker Desktop','com.docker.backend','dockerd'
```

Результаты:

| Проверка | Результат |
|---|---|
| Docker CLI | `docker: NOT FOUND`; `cmd /c "docker --version"` → `'docker' is not recognized`, exit `1` |
| Docker Compose | `docker compose version` → `'docker' is not recognized`, exit `1` |
| Docker Desktop | не найден: отсутствуют `C:\Program Files\Docker`, `%LOCALAPPDATA%\Docker`, `%ProgramData%\Docker` |
| Служба `com.docker.service` | отсутствует |
| Любая служба со словом `docker` | отсутствует |
| Процессы Docker | отсутствуют |
| Записи в Uninstall (HKLM/HKCU) | Docker/Supabase не найдены |
| Docker Engine | не запущен (CLI и службы нет) |
| `docker info` | **не выполнялся**: CLI отсутствует |
| Тестовый контейнер | **не запускался**: Engine не готов, по условию задачи контейнеры не запускаются |

Вывод: Docker отсутствует полностью. Проверить версии и работоспособность Engine невозможно.

## 5. Supabase CLI

Проверено:

```powershell
Get-Command supabase
where.exe supabase
supabase --version
```

Результаты:

| Проверка | Результат |
|---|---|
| `supabase` в PATH | не найден |
| `where.exe supabase` | `INFO: Could not find files for the given pattern(s).` |
| `supabase --version` | `'supabase' is not recognized`, exit `1` |
| Типовые места установки | не найдены: `%LOCALAPPDATA%\Programs\supabase`, `%LOCALAPPDATA%\supabase`, `C:\Program Files\supabase`, Scoop shims, Chocolatey bin |
| Глобальные npm-пакеты | не проверялись как источник CLI: каталог `C:\Users\User\AppData\Roaming\npm` отсутствует, `npm ls -g` завершается `ENOENT` |
| `supabase start` | недоступна (нет CLI) |
| `supabase status` | недоступна (нет CLI) |
| `supabase stop` | недоступна (нет CLI) |

Дополнительно:

- Node.js: `v26.14.0`.
- npm: `11.21.3` (`npm.cmd`).
- `npx.cmd` доступен (`npx.cmd --version` → `11.21.3`).
- `npx` как `.ps1`-обёртка блокируется политикой выполнения PowerShell (`Restricted`); `npx.cmd` работает.
- `npx supabase ...` намеренно не запускался: это скачало бы пакет, то есть фактически установку, что запрещено условиями задачи.

Вывод: Supabase CLI отсутствует, версия не определяется, локальный стек не запускался.

## 6. Порты

Проверено через `Get-NetTCPConnection -LocalPort`; процессы не останавливались и порты не освобождались.

| Порт | Назначение | Состояние |
|---|---|---|
| `54320` | shadow DB (default) | FREE |
| `54321` | Supabase API (PostgREST) | FREE |
| `54322` | Supabase DB | FREE |
| `54323` | Supabase Studio | FREE |
| `54324` | локальная почта (Mailpit/Inbucket) | FREE |
| `54325` | дополнительный локальный порт | FREE |
| `54327` | analytics (default disabled) | FREE |
| `54328` | analytics vector (default disabled) | FREE |
| `54329` | pooler (default disabled) | FREE |
| `55432` | существующий локальный PostgreSQL | FREE |
| `55436` | порт, использованный в GE-008 | FREE |
| `8083` | edge runtime inspector (default enabled) | FREE |

Слушающих процессов на этих портах нет. Локальный PostgreSQL остановлен: `scripts/dev-db.ps1 status` → `Server is stopped (data: C:\Users\User\AppData\Local\gurps-easy-dev\pgdata)`. Порт `55432` сейчас свободен; конфликт из GE-008 в этой сессии не воспроизводится.

## 7. Конфигурация `supabase/config.toml`

Файл существует. SHA-256:

```text
2050bb12132c0cba9b3df091fdc90e2fa35d7283e9d841a7dd43770c160f30d2
```

Содержимое:

```toml
project_id = "gurps-easy"

[api]
enabled = true
port = 54321
schemas = ["public"]
extra_search_path = ["public", "extensions"]
max_rows = 1000

[db]
port = 54322
major_version = 16

[db.migrations]
enabled = true

[db.seed]
enabled = false

[studio]
enabled = false
port = 54323

[auth]
enabled = true
site_url = "http://127.0.0.1:5173"
additional_redirect_urls = ["http://127.0.0.1:5173"]
jwt_expiry = 3600

[auth.email]
enable_signup = true
enable_confirmations = false

[storage]
enabled = false

[realtime]
enabled = false
```

Сверка с установленной версией Supabase CLI **не выполнялась**, потому что CLI отсутствует. Ниже — сверка с актуальной документацией CLI (страница `Supabase CLI config`, получена 2026-12-11) и перечень возможных несовместимостей.

### 7.1. Возможные несовместимости

| Пункт | Оценка | Комментарий |
|---|---|---|
| `db.major_version = 16` | **Высокий риск** | В документации default — `15`; для OrioleDB упоминаются `15` или `17`. Поддержка `16` локальным образом не подтверждена. Если CLI/образ не поддерживает 16, `supabase start` завершится ошибкой. Нужно привести версию к поддерживаемой и согласовать с remote DB. |
| `[db.migrations] enabled = true` | Средний риск | В текущей документации описан только `db.migrations.schema_paths`; ключа `enabled` нет. Возможно, он игнорируется или считается неизвестным. Миграции Supabase CLI применяет при старте и без этого ключа. |
| `[studio] enabled = false` | Не блокер | Studio не запустится, порт `54323` останется свободным. Для проверки PostgreSQL/PostgREST/Auth это допустимо; для UI нужно включить. |
| `api.schemas = ["public"]` | Не блокер | `app` намеренно не публикуется. `storage`/`graphql_public` не экспонируются; storage отключён, GraphQL проектом не используется. |
| `[db.seed] enabled = false` без `sql_paths` | Не блокер | Валидная конфигурация: seed отключён. |
| `auth.site_url` / redirect на `127.0.0.1:5173` | Не блокер | Frontend ещё отсутствует; для API/Auth-тестов адрес допустим. |
| `auth.email.enable_confirmations = false` | Не блокер | Подтверждение email отключено; локальная почта для входа не обязательна. |

### 7.2. Отсутствующие параметры (действуют значения по умолчанию)

| Секция / параметр | Default | Влияние |
|---|---|---|
| `db.shadow_port` | `54320` | Порт свободен; можно задать явно. |
| `db.pooler.*` | `enabled = false`, порт `54329` | Pooler по умолчанию выключен; порт свободен. |
| `edge_runtime.*` | `enabled = true`, inspector `8083` | Может запустить дополнительный сервис; порт `8083` свободен. Для minimal-стека можно явно отключить. |
| `analytics.*` | `enabled = false` | Analytics по умолчанию выключен; порты `54327`/`54328` свободны. |
| `[inbucket]` / mail-настройки | локальная почта по умолчанию | При `enable_confirmations = false` не требуется; при включении подтверждений нужно настроить. |
| `auth.email.smtp.*` | локальный mail | Не требуется при отключённых подтверждениях. |
| `auth.hook.*`, `auth.mfa.*`, `auth.external.*` | выключены | Для базовой проверки Auth не нужны. |
| `functions.*` | нет функций | Edge Functions не используются. |
| `db.seed.sql_paths` | `[]` | Seed отключён. |

Вывод: конфигурация в целом соответствует минимальному локальному стеку (API + DB + Auth), но перед первым `supabase start` нужно проверить `major_version` и `[db.migrations] enabled`, а также явно зафиксировать необязательные секции, чтобы поведение не зависело от версии CLI.

## 8. Готовность: что есть и чего нет

### 8.1. Готово

- Windows 10 Pro x64, 16 ГБ RAM, достаточно свободного места на `C:` и `R:`.
- Аппаратная виртуализация включена (firmware, SLAT, VM monitor extensions).
- Все нужные порты свободны.
- Git-ветка `development` синхронизирована, рабочее дерево чистое.
- `supabase/config.toml` присутствует; миграции и SQL-тесты проекта уже проверены на локальном PostgreSQL (GE-008).

### 8.2. Отсутствует

- WSL2 и Linux-дистрибутив.
- Компонент `VirtualMachinePlatform` (нужен для WSL2-бэкенда Docker Desktop).
- Docker Desktop, Docker CLI, Docker Compose, Docker Engine.
- Supabase CLI.
- Подтверждённая совместимость `config.toml` с установленной версией CLI.

### 8.3. Что мешает запустить Supabase Local

| Блокер | Причина | Точный следующий шаг |
|---|---|---|
| **B-1. WSL2** | Компоненты WSL и VirtualMachinePlatform отключены, дистрибутивов нет | В PowerShell от администратора: `wsl --install` (или включить `Microsoft-Windows-Subsystem-Linux` и `VirtualMachinePlatform` через DISM), перезагрузиться, затем `wsl --set-default-version 2` и `wsl --install -d Ubuntu`; проверить `wsl --status` и `wsl -l -v` |
| **B-2. Docker** | Нет Docker Desktop/CLI/Engine | Установить Docker Desktop, включить WSL2-бэкенд (или Hyper-V), запустить, проверить `docker info` и `docker compose version`; только после этого — `docker run --rm hello-world` |
| **B-3. Supabase CLI** | CLI не установлен | Установить Supabase CLI (Scoop, npm global или официальный бинарник), проверить `supabase --version`; затем `supabase start` |
| **B-4. Конфигурация** | `db.major_version = 16` не подтверждён; `[db.migrations] enabled` не описан в документации | После установки CLI проверить поддерживаемые версии; поставить `major_version = 15` или `17`, согласовав с remote DB; убрать/подтвердить `[db.migrations] enabled`; выполнить `supabase start` |
| **B-5. Policy (не блокер)** | PowerShell `Restricted` блокирует `.ps1`-обёртки npm/npx | Использовать `npm.cmd`/`npx.cmd` или `Set-ExecutionPolicy -Scope Process Bypass` в текущей сессии; для standalone Supabase CLI не требуется |

Порядок: **B-1 → B-2 → B-3 → B-4**. Начинать `supabase start` до готовности WSL2 и Docker нельзя.

## 9. Ограничения диагностики

1. Задача выполнена как read-only preflight: ничего не устанавливалось, не включалось и не перенастраивалось.
2. WSL2, Docker и Supabase CLI не запускались; выводы об их отсутствии основаны на PATH, типовых путях, службах, процессах и реестре.
3. `Get-WindowsOptionalFeature` требовал elevation и не выполнялся; состояние компонентов получено через `Win32_OptionalFeature` (`InstallState = 2` — Disabled).
4. Наличие аппаратной виртуализации определено по firmware-флагам и `systeminfo`, а не пробным запуском виртуальной машины.
5. Docker Engine не проверялся через `docker info`, тестовый контейнер не запускался — по условию задачи при неготовом Engine контейнеры не запускаются.
6. Supabase CLI отсутствует, поэтому `config.toml` сверялся с документацией, а не с установленной версией; фактическая совместимость будет известна только после установки CLI.
7. Актуальность документации CLI проверена на дату `2026-12-11`; конкретная будущая версия CLI может изменить набор ключей.
8. Секреты, токены, пароли и строки подключения с учётными данными не собирались и в отчёт не включались.
9. Существующий PostgreSQL не запускался и не изменялся; его порт только проверялся на занятость.

## 10. Публикация

- Ветка: `development`.
- Изменённый файл: `reports/latest-opencode-report.md` (полная замена предыдущего отчёта GE-008; дублирования нет).
- Сообщение основного коммита: `chore: add GE-009 Supabase local preflight report`.
- Код, миграции, тесты, `config.toml`, WSL, Docker, Supabase CLI и PostgreSQL не изменялись.
- `main` не изменялся; force push не использовался; ветки и файлы не удалялись.
- Основной коммит: `476b9dead3b79294f99efff581459e7592e8505a`.
- `git push origin development` → `f75ac29..476b9de  development -> development`, exit code `0`.
- `git ls-remote origin refs/heads/development` после push → `476b9dead3b79294f99efff581459e7592e8505a`.
- Настоящая строка со SHA добавлена отдельным docs-коммитом (метаданные публикации); содержимое диагностики от этого не меняется.

## 11. Итоговый статус

| Пункт | Статус |
|---|---|
| Git синхронизирован | да (`f75ac29`) |
| Windows/архитектура/PowerShell | проверены |
| Аппаратная виртуализация | доступна |
| WSL2 | недоступен, дистрибутивов нет |
| Docker Desktop/CLI/Engine | отсутствуют |
| Supabase CLI | отсутствует |
| Порты | все проверенные свободны |
| `config.toml` | прочитан; есть риски совместимости |
| Supabase Local запущен | нет (запрещено условиями и невозможно без блокеров) |
| Изменения системы | нет |

**Итог: Supabase Local на текущем компьютере запустить нельзя.** Требуются WSL2/VirtualMachinePlatform, Docker Desktop с Engine и Supabase CLI; после их установки нужно проверить `db.major_version` и ключ `[db.migrations] enabled`. Диагностика выполнена без установки и без изменения существующего PostgreSQL.
