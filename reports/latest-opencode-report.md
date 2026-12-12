# GE-015.5 — UX hardening (первый пакет)

**Статус:** пакет изменений опубликован в development. GitHub Actions: синтаксис всех JS-модулей PASS, 36/36 unit tests PASS. Браузерная и Supabase runtime-проверка не выполнялись; GE-015.5 остаётся открытым.

## Основание

Пользователь подтвердил успешное создание кампании и приглашения, вступление второго аккаунта и работу разделов участников/приглашений. Ранее пользователь предоставил вывод 35/35 JS tests и успешных syntax checks для GE-015.4.

## Изменения

- Исправлена критичная UX-ошибка notice(): ранее уведомление заменяло все дочерние элементы контейнера, из-за чего после ошибки форма могла исчезнуть. Теперь уведомление размещается в отдельной live-region и не уничтожает форму/экран.
- Ошибки получают role=alert, обычные статусы — role=status.
- Добавлен API-метод hasPermission() для вызова существующей SQL-функции has_campaign_permission; новых прав и миграций не добавлено.
- На экране участников управляющие элементы отображаются по серверной матрице: campaign.roles.manage для смены ролей и campaign.members.manage только для удаления игроков. Владелец защищён от UI-операций удаления.
- На экране кампании редактирование и архивирование отображаются только при наличии campaign.edit и campaign.archive.
- На экране приглашений доступ к списку, создание и отзыв проверяются по invitation.view, invitation.create и invitation.revoke.
- Выдача роли GM в приглашении доступна только роли с campaign.roles.manage; GM может приглашать игроков, но не других мастеров. Это соответствует миграциям 0004_seed_permissions.sql и 0008_invitation_role_permissions.sql.
- Улучшены перенос длинных имён/кодов и поведение панели действий на мобильном экране.
- Добавлена поддержка prefers-reduced-motion.
- Добавлен unit test для permission RPC и исправлен тестовый mock для boolean-ответа.\n- Добавлен GitHub Actions workflow для автоматической проверки синтаксиса и unit tests на Node.js 22.

## Источники ролевой модели

- supabase/migrations/0004_seed_permissions.sql — исходная матрица role_permissions.
- supabase/migrations/0008_invitation_role_permissions.sql — ограничение на создание приглашений с ролью GM.
- supabase/migrations/0002_functions.sql — функция has_campaign_permission и серверные проверки.
UI только отражает разрешения; серверная проверка остаётся обязательной.

## Ограничения

- Новый unit test включён в успешный CI-прогон 36/36.
- Browser tests и реальный runtime вызов has_campaign_permission не проверены.
- Не проверено поведение всех RLS/RPC операций на живом локальном Supabase.
- GE-015.5 не завершён: нужны автоматизированные browser tests, проверка мобильного интерфейса и полный регрессионный прогон.

## Проверки

| Проверка | Статус |
|---|---|
| Анализ SQL permission matrix | PASS, миграции просмотрены |
| Изменения опубликованы в development | PASS |\n| GitHub Actions workflow | PASS, run 49004783584 |
| GitHub compare / перечень изменённых файлов | PASS |
| JS unit tests | PASS, 36/36 в GitHub Actions run 49004783584 |
| node --check | PASS для всех app/src и app/tests *.mjs в GitHub Actions |
| Supabase runtime/RPC | NOT RUN |
| Browser/mobile | NOT RUN |
