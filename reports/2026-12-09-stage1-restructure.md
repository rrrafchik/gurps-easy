# Этап 1.2. Реструктуризация в монорепозиторий

| Поле | Значение |
|---|---|
| ID задачи | GE-002 |
| Название | Перенос старой версии в `legacy/` и создание структуры монорепозитория |
| Цель | Разделить замороженную версию 1 и новую платформу, сохранив историю и работоспособность |
| Статус | `completed` (ожидает `audit_required`) |
| Дата | 2026-12-09 |
| Исполнитель | OpenCode |
| Репозиторий | https://github.com/rrrafchik/gurps-easy |
| Ветка | `development` |
| Исходный commit | `e993e4133af0c246c9ebf9d4e57a1846e058a96d` |
| Итоговый commit | указывается в истории после публикации |
| Исходное ТЗ | ТЗ v2.0 §2.2, §3.7, §22 (этап 2), ADR-0001 |

## 1. Исходное состояние

- `development` = `e993e41`, рабочее дерево чистое.
- Старая версия лежала в корне репозитория.
- `reports/` и `docs/adr/` уже существовали.
- ADR-0001 имел статус `proposed`.

## 2. Архитектурное решение

Владелец продукта утвердил **вариант C** из ADR-0001 — монорепозиторий с каталогом `legacy/` для замороженной версии.

Рассмотренные варианты и их сравнение зафиксированы в `docs/adr/0001-repository-and-version-organization.md`.

## 3. Что сделано

Перенос без изменения содержимого файлов (`git mv`):

```text
server/                -> legacy/server/
src/                   -> legacy/src/
tests/                 -> legacy/tests/
scripts/               -> legacy/scripts/
index.html             -> legacy/index.html
package.json           -> legacy/package.json
Start GURPS Easy.bat   -> legacy/Start GURPS Easy.bat
README.md              -> legacy/README.md
```

Дополнительно:

- создан корневой `README.md` с описанием монорепозитория, статуса и структуры;
- в `.gitignore` добавлено правило `/legacy/data/`;
- корневое правило `/data/` сохранено;
- ADR-0001 переведён в статус `accepted` и дополнен разделом «Реализация»;
- обновлён список отчётов в `reports/README.md`.

## 4. Изменённые файлы

| Файл | Изменение |
|---|---|
| `legacy/**` | перенос 51 файла без изменения содержимого |
| `README.md` | новый корневой файл |
| `.gitignore` | добавлено `/legacy/data/` |
| `docs/adr/0001-repository-and-version-organization.md` | статус `accepted`, раздел «Реализация» |
| `reports/README.md` | новый отчёт в списке |
| `reports/2026-12-09-stage1-restructure.md` | этот отчёт |

## 5. Изменения БД и миграций

Миграции не изменялись. SQL-файлы перемещены вместе с `server/migrations/`.

Путь к базе данных вычисляется через `import.meta.url`, поэтому после переноса рабочая БД версии 1 создаётся в `legacy/data/gurps-easy.sqlite`. Каталог исключён из Git.

Корневая `data/gurps-easy.sqlite` не удалялась и не изменялась — сохранена как архив.

## 6. Изменения API и UI

Не изменялись. Сервер версии 1 раздаёт те же URL (`/`, `/src/app.js` и остальные) из каталога `legacy/`.

## 7. Результаты тестов

Запуск в каталоге `legacy/`:

```text
tests 126
pass 126
fail 0
duration_ms 11104
exit code 0
```

Integration-проверка сервера:

```text
GET /api/health  -> 200 {"status":"ok","server":"ok","database":"ok","schemaVersion":2}
GET /            -> 200, 1917 байт
GET /src/app.js  -> 200, 19415 байт
```

Security-тесты: отдельных не добавлялось; поведение не изменилось.

## 8. Непройденные проверки

Нет. Проверка на Linux и в CI не выполнялась.

## 9. Ограничения

- Каталоги `app/`, `supabase/`, `packages/` ещё не созданы: они появятся на этапе 2 вместе с содержимым.
- `main` не изменялся.
- Версия 1 не развивается, только сохранена.

## 10. Незакрытые задачи

1. Спроектировать архитектуру версии 2 и модель данных (этап 2).
2. Создать `supabase/` с конфигурацией и первой миграцией.
3. Настроить CI.
4. Обновить `AGENTS.md` под новый процесс (ожидает решения владельца).

## 11. Как воспроизвести

```powershell
git clone --branch development https://github.com/rrrafchik/gurps-easy.git gurps-easy-check
cd gurps-easy-check\legacy
npm.cmd test
npm.cmd start
```

Ожидается: 126 тестов пройдено, `http://localhost:8000/api/health` возвращает `schemaVersion: 2`.

## 12. Публикация

После коммита и push проверяется совпадение `git rev-parse HEAD` и `git ls-remote origin refs/heads/development`.
