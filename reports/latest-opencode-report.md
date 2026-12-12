# GE-016 — модуль персонажей: текущий отчёт

**Статус:** GE-016.1 backend foundation и GE-016.2 первый вкладочный UI опубликованы в development. JS CI проходил успешно на коммитах UI (41/41 unit tests, syntax checks). SQL migrations 0010–0011 и полный SQL regression suite 01–06 успешно применены/выполнены в GitHub Actions на чистом PostgreSQL 17. Локальный Supabase и browser runtime test не выполнены.

## Репозиторий
- `rrrafchik/gurps-easy`, ветка `development`.
- `main` не изменялась.
- Последний известный HEAD при подготовке этого отчёта: см. branch development в GitHub; дальнейшие коммиты документации запускают тот же JS workflow.

## GE-016.1 — backend foundation
- `supabase/migrations/0010_characters.sql`: public.characters, JSONB data, owner/campaign references, version, timestamps, archive marker, indexes, trigger.
- Разрешения character.create (owner/GM/player) и character.manage (owner/GM).
- RLS: участники кампании читают активные листы; создавать можно только собственный лист; владелец листа может редактировать свой лист; owner/GM могут управлять листами кампании.
- `app/src/api/character-api.mjs`: list/get/create/update; валидация имени/концепции/data object; optimistic concurrency через expectedVersion.
- `app/tests/character-api.test.mjs`: 5 тестов; на коммите UI workflow подтвердил суммарно 41/41 unit tests.

## GE-016.2 — интерфейс
- Добавлены маршруты списка персонажей кампании, создания нового листа и открытия листа по id.
- На странице кампании появилась ссылка «Персонажи».
- В редакторе восемь вкладок: Общее, Характеристики, Навыки, Преимущества, Недостатки, Боевые параметры, Снаряжение, Заметки.
- Переключение вкладок сохраняет draft в памяти редактора; данные собираются перед переключением/сохранением.
- Базовые характеристики ST/DX/IQ/HT стартуют со значения 10. Это только значения листа; point costs и derived stats не рассчитываются.
- Списки навыков/преимуществ/недостатков/снаряжения пока вводятся по одному пункту в строке. Это промежуточный UX, не полноценный каталог trait-ов.
- Вкладка боевых параметров пока показывает, какие показатели будет рассчитывать GE-017; неподтверждённые формулы не подставляются.
- Сохранение создаёт персонажа или обновляет его с optimistic concurrency; конфликт версии отображается явно.
- Есть предупреждение при уходе с листа с несохранёнными изменениями (для ссылок приложения и закрытия/перезагрузки вкладки).
- Пользователь, не являющийся владельцем листа или GM/owner кампании, получает read-only режим.
- CSS адаптирует горизонтальные вкладки для мобильного экрана.

## Дополнительное укрепление БД
- `supabase/migrations/0011_character_policy_hardening.sql`: запрет прямого вызова trigger function для клиентских ролей; trigger function получает пустой search_path; право владельца редактировать лист явно зависит от активного членства; owner/GM сохраняют character.manage.
- `supabase/tests/06_characters.sql`: регрессионные проверки разрешений, grants, запрета DELETE, создания своего листа, запрета подмены owner_id/version, запрета игроку изменять чужой лист, доступа GM, изоляции постороннего и отзыва доступа после удаления участника.
- SQL тест включается существующим `supabase/tests/run-tests.ps1`: он выбирает все файлы `NN_*.sql` автоматически.

## Проверки
| Проверка | Статус |
|---|---|
| GitHub Actions JS syntax + unit tests | PASS на UI коммитах, 41/41 tests |
| SQL migrations 0001–0011 на чистом PostgreSQL 17 | PASS, workflow run 49028621560 |
| SQL regression suite `01_schema.sql`–`06_characters.sql` | PASS, все 6 файлов выполнены |
| RLS/JWT SQL integration suite | PASS на PostgreSQL 17 с Supabase compatibility shim; отдельный local Supabase runtime ещё не проверен |
| Browser/mobile smoke test | NOT RUN |

Подтверждённые workflow runs включают полный PostgreSQL/JavaScript прогон:\n- https://github.com/rrrafchik/gurps-easy/actions/runs/49028621560\n\nПодтверждённые предыдущие JS workflow runs включают:
- https://github.com/rrrafchik/gurps-easy/actions/runs/49028122317
- https://github.com/rrrafchik/gurps-easy/actions/runs/49028183183
- https://github.com/rrrafchik/gurps-easy/actions/runs/49028222598
- https://github.com/rrrafchik/gurps-easy/actions/runs/49028313229

## Важные ограничения
- Наличие кода и успешный JS CI не доказывают корректность SQL миграций или RLS runtime.
- SQL regression suite прошёл в CI на одноразовой чистой PostgreSQL 17. Для локальной проверки можно использовать существующий защищённый runner на отдельной тестовой БД; не использовать `supabase db reset`, `scripts/dev-db.ps1 reset`, удаление Docker volumes или `supabase stop --no-backup`.
- Необходимо проверить на браузере: создание, переключение восьми вкладок, редактирование каждого поля, обновление страницы, сохранение, конфликт версии в двух сессиях, read-only листа другого игрока, мобильную ширину.
- JSONB пока валидируется на верхнем уровне как object; полной JSON schema и серверной проверки разделов ещё нет.
- Навыки/trait-ы/equipment ещё не имеют структурированного каталога, уровней, стоимости, массы/цен и modifiers.
- Rules engine GURPS 4e не реализован.

## Следующие задачи
1. GE-016.3: применить миграции 0010–0011 на тестовой БД, запустить SQL suite, исправить обнаруженные дефекты, не затрагивая рабочие данные.
2. Добавить UI/browser тесты, если harness будет согласован с ADR-0003; не добавлять тяжёлый framework без решения.
3. Уточнить/зафиксировать JSON schema версии character data и серверную валидацию.
4. GE-017: чистый GURPS 4e rules engine, каждый расчёт со ссылкой на Basic Set: Characters, страницу, статус проверки и граничные тесты.