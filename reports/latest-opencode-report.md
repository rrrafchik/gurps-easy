# GE-009-INSTALL — Автоматическая подготовка Supabase Local

| Поле | Значение |
|---|---|
| ID задачи | `GE-009-INSTALL` |
| Название | Автоматическая подготовка Windows 10 Pro x64 к запуску Supabase Local |
| Дата | 2026-12-11 |
| Ветка | `development` |
| Исходный HEAD | `a5aa052d39f618beb5a782fc07fe13cdccb50549` |
| Актуальный HEAD до публикации | `a5aa052d39f618beb5a782fc07fe13cdccb50549` |
| Статус | `partially_completed`, `blocked_on_admin_and_reboot` |
| Изменённые файлы репозитория | только `reports/latest-opencode-report.md` |
| Установлено | Supabase CLI `3.6.0` в пользовательский профиль |
| Не установлено | WSL2, Linux-дистрибутив, Docker Desktop |
| Supabase Local | не запускался |
| Перезагрузка | требуется для WSL2; не выполнялась |
| Публикация | основной коммит `a5a8c7e09273afc206229eebf130c355a684c1e4`; push `a5aa052..a5a8c7e` подтверждён; итоговый HEAD — в разделе 11 |

## Краткое резюме

- Git-ветка `development` синхронизирована: `HEAD = origin/development = a5aa052`, рабочее дерево чистое.
- Повторная диагностика подтвердила: Windows 10 Pro x64, build `19045`, аппаратная виртуализация включена, свободного места достаточно, сеть и официальные источники установки доступны.
- **WSL2 установить автоматически нельзя без административных прав.** Текущий процесс OpenCode не elevated: пользователь входит в группу администраторов, но токен группы имеет режим `deny only`; UAC включён. Включение `Microsoft-Windows-Subsystem-Linux` и `VirtualMachinePlatform` требует elevation и перезагрузки. По условию задачи UAC не обходился, перезагрузка не выполнялась — работа остановлена на этой границе.
- **Docker Desktop не устанавливался**, потому что WSL2 ещё не готов, а установка Docker также требует административных прав. Официальный установщик доступен, но не скачивался.
- **Supabase CLI установлен** официальным бинарником из GitHub Release `v3.6.0`: `supabase --version` → `3.6.0`. Контрольная сумма zip совпала с официальным `checksums.txt`.
- **Конфигурация проекта не изменялась.** `supabase config validate` выявил ошибку: `db.major_version = 16` не поддерживается CLI `3.6.0` (допустимы `15` и `17`), а также предупреждение об устаревшем `auth.email.enable_signup`. Подготовлено обоснование; изменение требует решения ChatGPT/владельца продукта.
- **Supabase Local не запускался.** Docker Engine отсутствует, конфигурация невалидна, миграции на существующей базе разработки не запускались.
- Существующий PostgreSQL `gurps_easy_dev` не изменялся и остаётся остановленным.

## 1. Синхронизация Git

Проверено:

```powershell
git rev-parse --abbrev-ref HEAD
git rev-parse HEAD
git fetch origin
git rev-parse origin/development
git rev-list --count HEAD..origin/development
git rev-list --count origin/development..HEAD
git status --short
```

Результат:

| Параметр | Значение |
|---|---|
| Ветка | `development` |
| HEAD до изменений | `a5aa052d39f618beb5a782fc07fe13cdccb50549` |
| `origin/development` после fetch | `a5aa052d39f618beb5a782fc07fe13cdccb50549` |
| Отставание | 0 |
| Опережение | 0 |
| Рабочее дерево | чистое |

Fast-forward не потребовался: локальная ветка уже совпадала с `origin/development`. `main` не изменялся, force push не использовался.

## 2. Этап 1. Повторная диагностика

### 2.1. Компьютер, ОС и ресурсы

| Параметр | Значение |
|---|---|
| Компьютер | `DESKTOP-ECFTDAP` |
| Пользователь | `DESKTOP-ECFTDAP\User` |
| ОС | Майкрософт Windows 10 Pro |
| Версия | `10.0.19045`, build `19045` |
| Архитектура ОС | 64-разрядная, `x64-based PC` |
| CPU | `Intel(R) Core(TM) i5-9600K CPU @ 3.70GHz` |
| RAM | ≈ `15.95` ГБ |
| Свободно на `C:` | ≈ `78.54` ГБ (после установки CLI) |
| Свободно на `R:` | ≈ `556.79` ГБ |
| PowerShell | `5.1.19041.2673`, Desktop, CLR `4.0.30319.42000` |
| Node.js | `v26.14.0` |
| npm | `11.21.3` |

Аппаратная виртуализация:

| Проверка | Значение |
|---|---|
| `VirtualizationFirmwareEnabled` | `True` |
| `SecondLevelAddressTranslationExtensions` (SLAT) | `True` |
| `HyperVRequirementVMMonitorModeExtensions` | `True` |
| `HypervisorPresent` | `False` |
| `systeminfo`: Virtualization Enabled In Firmware | `Yes` |

Вывод: процессор и прошивка поддерживают аппаратную виртуализацию; ограничение не в железе. Гипервизор сейчас не запущен.

### 2.2. Административные права и UAC

| Проверка | Значение |
|---|---|
| `WindowsPrincipal.IsInRole(Administrator)` | `False` |
| Членство в `BUILTIN\Администраторы` | есть, но `Group used for deny only` |
| `EnableLUA` | `1` (UAC включён) |
| `ConsentPromptBehaviorAdmin` | `5` |
| Режим текущего процесса | не elevated |

Вывод: для включения компонентов WSL2 и установки Docker Desktop нужен запуск PowerShell «от имени администратора» и подтверждение UAC. Автоматически, без пользователя, это не выполнялось.

### 2.3. WSL и компоненты Windows

| Проверка | Результат |
|---|---|
| `wsl.exe` | `C:\Windows\system32\wsl.exe`, версия файла `10.0.19041.2311` |
| `wsl --status` | пустой вывод, exit code `50` |
| `wsl --list --verbose` | exit code `1`, выводится справка (опция не поддерживается этой версией) |
| `wsl --version` | exit code `1`, выводится справка |
| `wsl --list --online` | работает; доступны Ubuntu, Debian, kali-linux, Oracle Linux, SUSE |
| Реестр `HKCU\Software\Microsoft\Windows\CurrentVersion\Lxss` | отсутствует |
| Установленные Appx WSL/Ubuntu/Debian | не найдены |
| Microsoft Store | установлен, `Microsoft.WindowsStore 22611.1401.8.0`, Status `Ok` |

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

Вывод: WSL2 не установлен и не включён, Linux-дистрибутивов нет. `wsl.exe` — встроенная версия Windows 10, которая ещё не поддерживает `--status`/`--version`, но поддерживает `--install`, `--list --online` и `--web-download`.

### 2.4. Docker

| Проверка | Результат |
|---|---|
| `Get-Command docker` | не найден |
| `cmd /c "docker --version"` | `'docker' is not recognized`, exit `1` |
| `docker compose version` | не выполнялась: CLI отсутствует |
| `Get-Command podman` | не найден |
| `C:\Program Files\Docker` | отсутствует |
| `%LOCALAPPDATA%\Docker` | отсутствует |
| `%ProgramData%\Docker` | отсутствует |
| Служба `com.docker.service` | отсутствует |
| Любая служба со словом `docker` | отсутствует |
| Процессы Docker | отсутствуют |
| Записи Uninstall (HKLM/HKCU) | Docker/Supabase не найдены |
| Docker Engine | не запущен |
| `docker info` | **не выполнялся**: CLI отсутствует |
| Тестовый контейнер | **не запускался**: Engine не готов |

Вывод: Docker отсутствует полностью. Проверить версию Engine и запустить контейнер невозможно.

### 2.5. Supabase CLI до установки

| Проверка | Результат |
|---|---|
| `Get-Command supabase` | не найден |
| `where.exe supabase` | ничего не найдено |
| `supabase --version` | `'supabase' is not recognized`, exit `1` |
| Типовые места установки | не найдены |
| Глобальные npm-пакеты | каталог `C:\Users\User\AppData\Roaming\npm` отсутствует; `npm ls -g` завершается `ENOENT` |

### 2.6. Сеть и официальные источники

| Источник | Результат |
|---|---|
| `https://learn.microsoft.com/en-us/windows/wsl/install` | HTTP `200` |
| `https://docs.docker.com/desktop/setup/install/windows-install/` | HTTP `200` |
| `https://supabase.com/docs/guides/local-development/cli/getting-started` | HTTP `200` |
| `https://github.com/supabase/cli/releases/latest` | HTTP `200` |
| `https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe` | HTTP `200`, `Content-Length: 605010864` |
| `wsl --list --online` | работает, список дистрибутивов получен |

Вывод: сеть доступна, официальные источники установки отвечают. Блокировка не сетевая.

### 2.7. Порты

Проверено через `Get-NetTCPConnection -LocalPort`:

| Порт | Назначение | Состояние |
|---|---|---|
| `54320` | shadow DB | FREE |
| `54321` | Supabase API (PostgREST) | FREE |
| `54322` | Supabase DB | FREE |
| `54323` | Supabase Studio | FREE |
| `54324` | локальная почта | FREE |
| `54325` | дополнительный локальный порт | FREE |
| `54327` | analytics | FREE |
| `54328` | analytics vector | FREE |
| `54329` | pooler | FREE |
| `55432` | существующий локальный PostgreSQL | FREE |
| `55436` | порт из GE-008 | FREE |
| `8083` | edge runtime inspector | FREE |

Слушающих процессов нет. `scripts/dev-db.ps1 status` → `Server is stopped (data: C:\Users\User\AppData\Local\gurps-easy-dev\pgdata)`.

### 2.8. Ожидающая перезагрузка

| Проверка | Значение |
|---|---|
| `Component Based Servicing\RebootPending` | `False` |
| `WindowsUpdate\Auto Update\RebootRequired` | `False` |
| `PendingFileRenameOperations` | 2 записи |

В системе уже есть 2 записи `PendingFileRenameOperations`, однако перезагрузка не выполнялась. Для включения компонентов WSL2 перезагрузка потребуется в любом случае.

## 3. Этап 2. WSL2 — остановка на границе административных прав

### 3.1. Что проверено

- Версия Windows `10.0.19045` поддерживает `wsl --install`.
- `wsl --install --help` подтверждает доступность команд установки.
- `wsl --list --online` получает официальный список дистрибутивов.
- Microsoft Store установлен.
- Компоненты `Microsoft-Windows-Subsystem-Linux` и `VirtualMachinePlatform` отключены.
- Linux-дистрибутивы отсутствуют.
- Текущий процесс не elevated, UAC включён.

### 3.2. Почему установка не выполнена

`wsl --install` и включение компонентов Windows требуют прав администратора. Текущая сессия OpenCode запущена без elevation; группа администраторов имеет режим `deny only`. Запуск `Start-Process -Verb RunAs`, запрос UAC или иной обход не использовались. Пользователь находится не за компьютером и не может подтвердить UAC. Перезагрузка также не выполнялась.

**Точное состояние:** WSL2 не установлен, компоненты отключены, дистрибутивов нет. Работа остановлена на границе «требуется elevation + перезагрузка».

### 3.3. Команды для пользователя (не выполнялись)

В PowerShell, запущенном **от имени администратора**:

```powershell
# Вариант 1: официальная установка WSL
wsl --install

# Вариант 2: явное включение компонентов, если wsl --install недоступен
dism.exe /online /enable-feature /featurename:Microsoft-Windows-Subsystem-Linux /all /norestart
dism.exe /online /enable-feature /featurename:VirtualMachinePlatform /all /norestart
```

После этого — **перезагрузка Windows**. После перезагрузки:

```powershell
wsl --set-default-version 2
wsl --install -d Ubuntu
wsl --status
wsl -l -v
```

Ожидаемый результат: `wsl --status` показывает WSL2, `wsl -l -v` — Ubuntu с `VERSION 2`.

### 3.4. Что не сделано

- `wsl --install` не запускался.
- DISM-команды не запускались.
- Компоненты Windows не включались.
- Linux-дистрибутив не устанавливался.
- Перезагрузка не выполнялась.

## 4. Этап 3. Docker Desktop — не устанавливался

Docker Desktop не устанавливался, потому что:

1. WSL2 ещё не готов.
2. Установка Docker Desktop требует административных прав.
3. По условию задачи Docker нельзя запускать, пока WSL2 не готов.

Проверено только наличие официального установщика:

| Параметр | Значение |
|---|---|
| URL | `https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe` |
| HTTP HEAD | `200 OK` |
| Размер | `605010864` байт |
| Скачивание | не выполнялось |
| Установка | не выполнялась |
| WSL2 backend | не настраивался |
| Kubernetes | не включался |

### 4.1. Следующие шаги после WSL2

1. Скачать официальный Docker Desktop Installer с `https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe`.
2. Установить с параметрами по умолчанию, использовать **WSL2 backend**.
3. Не включать Kubernetes.
4. Запустить Docker Desktop и дождаться готовности Engine.
5. Проверить:

```powershell
docker --version
docker compose version
docker info
docker run --rm hello-world
```

Только после успешного `docker info` и `hello-world` можно переходить к `supabase start`.

## 5. Этап 4. Supabase CLI — установлен

### 5.1. Источник и проверка подлинности

| Параметр | Значение |
|---|---|
| Официальный релиз | `https://github.com/supabase/cli/releases/tag/v3.6.0` |
| Версия | `3.6.0` |
| Дата релиза | `2026-12-10T10:17:20Z` |
| Asset | `supabase_3.6.0_windows_amd64.zip` |
| Размер zip | `66890347` байт |
| SHA-256 zip (факт) | `709cdf319a551d687df2f8c74621e6de2706d16b835a08f62f459b3d9516a072` |
| SHA-256 zip (официальный `checksums.txt`) | `709cdf319a551d687df2f8c74621e6de2706d16b835a08f62f459b3d9516a072` |
| Совпадение | да |
| SHA-256 установленного `supabase.exe` | `3d6fa4ce6d9a7ad687ecc57d60694b2921170f06c87d796f444d9605b0e6d639` |
| Размер `supabase.exe` | `146835968` байт |
| Authenticode | `NotSigned` |

Официальная контрольная сумма `checksums.txt` совпала с фактической SHA-256 скачанного архива. Бинарник не подписан Authenticode, поэтому проверка выполнялась по официальной контрольной сумме релиза.

### 5.2. Установка

| Параметр | Значение |
|---|---|
| Каталог установки | `C:\Users\User\AppData\Local\Programs\supabase` |
| Исполняемый файл | `C:\Users\User\AppData\Local\Programs\supabase\supabase.exe` |
| Тип установки | пользовательская, без административных прав |
| Зависимость от WSL2/Docker | отсутствует: CLI устанавливается независимо |
| Пользовательский PATH | каталог добавлен в `HKCU\Environment\Path` |
| Текущая сессия OpenCode | PATH ещё не подхвачен; нужен перезапуск терминала/сессии |
| Проверка по полному пути | `supabase.exe --version` → `3.6.0` |

Проверено:

```powershell
supabase --version
supabase --help
supabase start --help
supabase config validate
supabase status
```

Результаты:

| Команда | Результат |
|---|---|
| `supabase --version` | `3.6.0`, exit `0` |
| `supabase --help` | справка получена, команды `start`, `status`, `config`, `db` доступны |
| `supabase start --help` | справка получена, exit `0` |
| `supabase config validate` | exit `1`: ошибка `db.major_version = 16` и предупреждение `auth.email.enable_signup` |
| `supabase status` (реальный конфиг) | exit `1`: сначала ошибка конфигурации, затем Docker не проверялся |
| `supabase status` (временный валидный конфиг) | exit `1`: `docker: command not found (podman also not found)` |

### 5.3. Проверка обращения к Docker Engine

С реальным `config.toml` команда `supabase status` останавливается на ошибке конфигурации. Чтобы отдельно проверить Docker, использовалась временная копия конфигурации с валидным `db.major_version = 17`; проектный файл не изменялся.

Точный результат:

```json
{"linked_project":null,"_tag":"Error","error":{"code":"StatusDbInspectError","message":"failed to inspect container health: docker: command not found (podman also not found) — install Docker Desktop or Podman and ensure it is on PATH"}}
```

Вывод: Supabase CLI установлен и работает, но не может обратиться к Docker Engine, потому что Docker отсутствует.

## 6. Этап 5. Конфигурация проекта — проверена, не изменена

Файл `supabase/config.toml` существует, SHA-256:

```text
2050bb12132c0cba9b3df091fdc90e2fa35d7283e9d841a7dd43770c160f30d2
```

Файл не изменялся.

### 6.1. Результат `supabase config validate`

```json
{"schema_version":1,"valid":false,"complete":true,"file":"supabase\\config.toml","format":"toml","remotes":[],"unknown_values":0,"deferred":[],"errors":[{"code":"invalid_value","severity":"error","key":"db.major_version","path":"db.major_version","reason":"unsupported Postgres version","help":"use one of 15, 17","line":17,"column":17,"end_line":17,"end_column":19}],"warnings":[{"code":"deprecated_key","severity":"warning","key":"auth.email.enable_signup","path":"auth.email.enable_signup","reason":"deprecated, will be removed in v4","help":"use auth.email.enabled instead","line":36,"column":1,"end_line":36,"end_column":14}],"message":"supabase\\config.toml has 1 problem"}
```

| Тип | Ключ | Значение | Комментарий |
|---|---|---|---|
| Ошибка | `db.major_version` | `16` | CLI `3.6.0` поддерживает только `15` и `17` |
| Предупреждение | `auth.email.enable_signup` | `true` | устаревший ключ; в v4 будет удалён, рекомендуется `auth.email.enabled` |
| Неизвестные ключи | — | `unknown_values: 0` | остальные ключи распознаны |
| Полнота | — | `complete: true` | конфигурация прочитана полностью |

### 6.2. Проверка версий PostgreSQL

Официальный реестр образов `supabase/postgres`:

| Запрос | Результат |
|---|---|
| Теги `15.*` | существуют (например, `15.20.0.006`) |
| Теги `17.*` | существуют (например, `17.12.0.006`) |
| Теги `16.*` | **не найдены** (`total=0`) |

Это подтверждает, что `db.major_version = 16` не может быть запущен локальным Supabase Stack: образа PostgreSQL 16 для локального Supabase нет.

### 6.3. Проверка временных вариантов

Чтобы отделить ошибку версии от остальных параметров, использовались временные копии конфигурации. Проектный файл не изменялся.

| Временный вариант | Результат |
|---|---|
| `major_version = 15` | `valid: true`, остаётся только предупреждение `auth.email.enable_signup` |
| `major_version = 17` | `valid: true`, остаётся только предупреждение `auth.email.enable_signup` |
| `major_version = 17` + `auth.email.enabled = true` | `valid: true`, ошибок и предупреждений нет |

Вывод: кроме `db.major_version` и устаревшего `auth.email.enable_signup`, конфигурация совместима с CLI `3.6.0`. Ключ `[db.migrations] enabled` поддерживается (он присутствует в конфигурации по умолчанию CLI `3.6.0`).

Для получения эталонной конфигурации CLI `3.6.0` во временном каталоге выполнялся `supabase init --workdir <temp>`; созданный `supabase/config.jsonc` не копировался в проект и не изменял репозиторий.

### 6.4. Предлагаемое изменение (НЕ применено)

Требуется решение ChatGPT/владельца продукта:

```diff
 [db]
 port = 54322
-major_version = 16
+major_version = 17   # или 15; должно совпадать с версией remote Supabase

 [auth.email]
-enable_signup = true
+enabled = true
```

Обоснование:

- CLI `3.6.0` отклоняет `16` и предлагает `15` или `17`.
- В локальном registry `supabase/postgres` нет тегов `16.*`.
- Версия `17` — значение по умолчанию в конфигурации, созданной CLI `3.6.0`.
- Если целевой remote Supabase будет на PostgreSQL 15, нужно выбрать `15`; версия локальной БД должна совпадать с remote.
- Миграции проекта проверялись на обычном PostgreSQL (GE-008); после выбора версии их нужно повторно проверить на выбранном образе Supabase.

**Изменение не применялось.** Это соответствует условию задачи: «Не меняй версию PostgreSQL самостоятельно. Если требуется изменение конфигурации — подготовь обоснование и остановись для проверки ChatGPT».

## 7. Этап 6. Проверка готовности

| Проверка | Результат |
|---|---|
| Docker Engine | недоступен: CLI, служба и Engine отсутствуют |
| Docker Compose | недоступен |
| Supabase CLI | установлен, `3.6.0`, работает |
| Обращение CLI к Docker | невозможно: `docker: command not found` |
| Свободные порты | все проверенные свободны |
| Конфигурация проекта | невалидна: `db.major_version = 16` |
| WSL2 | не установлен |
| Готовность к `supabase start` | **нет** |

`supabase start` не запускался. Миграции на существующей базе разработки не запускались. `gurps_easy_dev` не изменялась и остаётся остановленной.

## 8. Что реально установлено, запущено и проверено

### 8.1. Установлено

- Supabase CLI `3.6.0` в `C:\Users\User\AppData\Local\Programs\supabase\supabase.exe`.
- Пользовательский PATH дополнен каталогом CLI.

### 8.2. Не установлено

- WSL2 и компоненты `VirtualMachinePlatform`.
- Linux-дистрибутив.
- Docker Desktop, Docker CLI, Docker Compose, Docker Engine.

### 8.3. Запущено

- Ничего из Supabase/Docker/WSL не запускалось.
- Существующий PostgreSQL не запускался.

### 8.4. Проверено

- Git-синхронизация.
- ОС, архитектура, RAM, дисковое пространство.
- Аппаратная виртуализация.
- Административные права и UAC.
- Состояние компонентов WSL/VirtualMachinePlatform/Hyper-V.
- Наличие Docker и его следов.
- Наличие Supabase CLI до и после установки.
- Сеть и официальные источники.
- Порты `54320`–`54329`, `55432`, `55436`, `8083`.
- `supabase config validate` на реальном и временных конфигах.
- `supabase status` и сообщение об отсутствии Docker.
- Контрольные суммы Supabase CLI.

### 8.5. Ключевые выполненные команды

```powershell
# Git
git fetch origin
git rev-parse HEAD
git rev-parse origin/development
git status --short

# ОС, права, виртуализация
Get-CimInstance Win32_OperatingSystem
Get-CimInstance Win32_Processor
Get-CimInstance Win32_ComputerSystem
Get-CimInstance Win32_OptionalFeature -Filter "Name='Microsoft-Windows-Subsystem-Linux'"
Get-CimInstance Win32_OptionalFeature -Filter "Name='VirtualMachinePlatform'"
whoami /groups

# WSL
wsl --status
wsl --list --verbose
wsl --version
wsl --list --online
wsl --install --help

# Docker
Get-Command docker
docker --version
docker compose version
Get-Service -Name '*docker*'

# Supabase CLI: скачивание и проверка
curl.exe -L --fail -o C:\Users\User\AppData\Local\Temp\opencode\supabase_3.6.0_windows_amd64.zip https://github.com/supabase/cli/releases/download/v3.6.0/supabase_3.6.0_windows_amd64.zip
Get-FileHash C:\Users\User\AppData\Local\Temp\opencode\supabase_3.6.0_windows_amd64.zip -Algorithm SHA256
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory('C:\Users\User\AppData\Local\Temp\opencode\supabase_3.6.0_windows_amd64.zip','C:\Users\User\AppData\Local\Temp\opencode\supabase-3.6.0-stage')
supabase --version
supabase --help

# Конфигурация и Docker-доступность
supabase config validate
supabase status
supabase status --workdir C:\Users\User\AppData\Local\Temp\opencode\ge009-check-17b

# Порты и существующая БД
Get-NetTCPConnection -LocalPort 54321
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 status
```

Команды `wsl --install`, DISM, установка Docker Desktop, `supabase start` и миграции **не выполнялись**.

## 9. Где остановился и почему

| Граница | Причина | Что нужно от пользователя |
|---|---|---|
| WSL2 | включение компонентов требует прав администратора; UAC включён; текущий процесс не elevated | запустить PowerShell от администратора и выполнить `wsl --install`, подтвердить UAC |
| Перезагрузка | требуется после включения WSL2/VirtualMachinePlatform | перезагрузить Windows вручную |
| Linux-дистрибутив | устанавливается после WSL2 и перезагрузки | выполнить `wsl --install -d Ubuntu` |
| Docker Desktop | зависит от WSL2 и требует административных прав | установить Docker Desktop после WSL2, использовать WSL2 backend |
| Конфигурация | `db.major_version = 16` не поддерживается; нужно решение 15/17 | подтвердить версию PostgreSQL и разрешить изменение конфигурации |
| `supabase start` | Docker Engine отсутствует, конфигурация невалидна | выполнить после WSL2 + Docker + исправления конфигурации |

## 10. Ограничения и безопасность

1. Задача выполнена без обхода UAC, без elevation и без автоматической перезагрузки.
2. WSL2, Linux-дистрибутив и Docker Desktop не устанавливались.
3. `wsl --install` не запускался, потому что требует административных прав.
4. Docker Engine не проверялся через `docker info`; тестовый контейнер не запускался.
5. `supabase start` не запускался; миграции не применялись.
6. Проектный `supabase/config.toml` не изменялся; для проверки совместимости использовались временные копии.
7. Существующий PostgreSQL `gurps_easy_dev` не изменялся; его файлы и данные не затрагивались.
8. `Get-WindowsOptionalFeature` требовал elevation и не выполнялся; состояние компонентов получено через `Win32_OptionalFeature`.
9. Supabase CLI не подписан Authenticode; подлинность проверена по официальной SHA-256 из `checksums.txt`.
10. Текущая сессия OpenCode не подхватила обновлённый пользовательский PATH; команда `supabase` станет доступна после перезапуска терминала/сессии. Проверка выполнялась по полному пути.
11. Секреты, пароли, токены и строки подключения с учётными данными не собирались и в отчёт не включались.
12. `main` не изменялся, force push не использовался, ветки и файлы не удалялись.

## 11. Публикация

- Ветка: `development`.
- Изменённый файл: `reports/latest-opencode-report.md` (полная замена предыдущего отчёта GE-009-PREFLIGHT; дублирования нет).
- Сообщение основного коммита: `chore: add GE-009 Supabase install report`.
- Код, миграции, тесты, `supabase/config.toml`, WSL, Docker и PostgreSQL не изменялись.
- `main` не изменялся; force push не использовался.
- Основной коммит: `a5a8c7e09273afc206229eebf130c355a684c1e4`.
- `git push origin development` → `a5aa052..a5a8c7e  development -> development`, exit code `0`.
- `git ls-remote origin refs/heads/development` после push → `a5a8c7e09273afc206229eebf130c355a684c1e4`.
- Метаданные публикации (эта строка) добавлены отдельным docs-коммитом `docs: record GE-009 install publication SHA`; его SHA и итоговый HEAD фиксируются в `git log` и сообщении ChatGPT.
- Ссылка на отчёт: `https://github.com/rrrafchik/gurps-easy/blob/development/reports/latest-opencode-report.md`.
- Ссылка на основной коммит: `https://github.com/rrrafchik/gurps-easy/commit/a5a8c7e09273afc206229eebf130c355a684c1e4`.

## 12. Итоговый статус

| Пункт | Статус |
|---|---|
| Git синхронизирован | да (`a5aa052`) |
| Повторная диагностика | выполнена |
| WSL2 | не установлен: требуется elevation + перезагрузка |
| Linux-дистрибутив | не установлен |
| Docker Desktop/Engine | не установлен |
| Supabase CLI | установлен, `3.6.0`, checksum подтверждён |
| PATH для CLI | добавлен в пользовательский профиль; нужен перезапуск сессии |
| `config.toml` | не изменён; выявлена несовместимость `major_version = 16` |
| Порты | все проверенные свободны |
| Supabase Local | не запускался |
| Существующий PostgreSQL | не изменялся, остановлен |
| Секреты | не публиковались |

**Итог:** Supabase CLI установлен и проверен. Полноценный Supabase Local пока невозможен: WSL2 требует административных прав и перезагрузки, Docker не установлен, а `db.major_version = 16` не поддерживается CLI `3.6.0`. Следующий шаг — выполнить установку WSL2 от администратора, перезагрузиться, установить Docker Desktop, затем согласовать версию PostgreSQL (`15` или `17`) и обновить конфигурацию.
