# GE-024 — Общая библиотека материалов кампании

**Статус:** реализован базовый срез общей библиотеки NPC/локаций/заметок и метаданных карт; JavaScript и database CI PASS (run 51127567414). Загрузка файлов/просмотр изображения карты отложены: Supabase Storage сейчас отключён в local config и его self-hosted policies/backup ещё не проверены.  
**Утверждено:** shared library на уровне кампании; один объект с GM/player projections; общая видимость материала и видимость отдельных полей; новые поля закрыты по умолчанию; скрытый материал недоступен и в UI, и в API; материалы открываются игроками по желанию, без принудительной презентации.

## 1. Назначение и типы
Единая библиотека материалов кампании: NPC, локации, заметки GM, изображения и карты. Материал может использоваться в разных сессиях, без дублирования записи для каждой сессии.

## 2. Предлагаемая модель
Не создавать один невалидируемый JSON blob для всего. Сначала определить общий metadata envelope (campaign_id, type, title, visibility, creator, timestamps, archived_at), затем типизированные payloads для NPC/location/note/map. Вариант хранения (typed tables vs validated JSONB) — архитектурное решение после анализа запросов и прав, не утверждённая схема.

## 3. NPC
Предлагаемые поля: name, public description, appearance, role, faction, location, GM-only notes, attributes, skills, advantages/disadvantages, abilities, equipment, portrait refs. По умолчанию все поля private; GM явно раскрывает нужные поля. Player projection исключает закрытые поля на сервере.

## 4. Локации и связи
Предлагаемые поля: name, description, region, linked NPCs, GM notes, media refs, map markers. Связь не раскрывает скрытый объект: каждая связанная сущность проходит собственную проверку доступа. Текстовые заметки GM private by default.

## 5. Карты и изображения
Входит: загрузка/просмотр изображения карты, маркеры, подписи, привязанные заметки, видимость карты и каждого маркера, zoom и мобильный просмотр. Не входит: tactical grid, tokens, movement, line of sight, measurement, collaborative drawing.

Хранить binary media вне JSONB. Выбор self-hosted storage (Supabase Storage или совместимое локальное хранилище) должен учитывать deploy из России, backup/restore, private access, upload limits. Не делать обязательной внешнюю облачную зависимость.

## 6. Безопасность
- Server-side projections для GM/player.
- Проверка membership и permissions на каждый read/write.
- UUID guessing не даёт доступ.
- Новые поля private by default.
- Hidden material немедленно исключается из следующих API reads.
- Проверка связанных NPC/location/media предотвращает утечки.
- MIME проверять по содержимому, лимит размера, allowlist типов, защита от HTML/script/SVG active content.
- Удаление и очистка файлов/ссылок — транзакционно или с безопасной orphan cleanup; shared media не удалять, пока есть ссылки.

## 7. Тесты
GM full read; player only published fields; new field private; hidden object denied by direct RPC; visibility change effective next request; stranger/removed member denied; hidden linked NPC doesn't leak via location; MIME spoofing/oversize/unsupported file; orphan cleanup; marker coordinates at 0/0, 100/100 and invalid out-of-range; historical session snapshots unaffected.

## 8. Критерии готовности
- [ ] Shared campaign library.
- [ ] NPC/location/note types.
- [ ] Field-level server privacy.
- [ ] Safe self-hosted media storage and backup.
- [ ] Map view/markers on desktop/mobile.
- [ ] SQL/JS privacy tests, CI and Chrome role smoke.

## 9. Открытые вопросы
Typed tables vs JSONB; какие поля можно раскрывать типично (предложение: никакие автоматически); storage deployment; file size/type limits; права удаления; media reuse and cleanup; import/export scope.


## Реализованный срез GE-024.1–GE-024.3 (2026-12-22)

- Append-only migration 0025 добавляет campaign_materials с типами npc/location/note/map, JSONB payload с ограничением разрешённых ключей, visibility envelope, field allowlist, архивированием и индексом кампании/типа.
- Таблица закрыта от прямого доступа authenticated/anon; все операции идут через узкие SECURITY DEFINER RPC с проверкой membership/character.manage.
- Player RPC исключает скрытые материалы целиком и возвращает только ключи из visible_fields. GM получает полное содержимое и настройки видимости. Новые поля не попадают в visible_fields автоматически.
- Добавлены RPC list/save/set visibility/archive, API методы и отдельная страница /campaigns/:id/materials с созданием, редактированием, архивированием и выбором видимости каждого заполненного поля.
- Навигация «Материалы» стала активной в постоянной комнате кампании.
- SQL regression 13_campaign_materials.sql покрывает закрытие таблицы, GM full read, player field projection, скрытый материал, запрещённые GM-only поля, outsider denial и немедленное исчезновение архивированного материала.
- UI использует textContent для пользовательского содержимого; payload ограничен 32 KiB сервером и клиентом.

## Ограничения текущего среза
- Карта пока представлена метаданными, а не загружаемым изображением. В supabase/config.toml Storage отключён. Не включать его без проверки локального Supabase Storage, bucket policies, лимитов MIME/размера и backup/restore. Поле storage_path не даёт клиенту права загружать файл.
- Маркеры, интерактивная карта, связи NPC↔локации и media reuse/cleanup не реализованы.
- Полная ручная Chrome role matrix остаётся в общем цикле после GE-025.


**CI evidence:** GitHub Actions run `51127567414` completed successfully; JavaScript and database jobs both PASS on commit `f3f0e0fe30dcf65a964c32d6891956e7664f04de`.


## GE-024.4 — единая карточка NPC и JSON import (2026-12-24)

**Решение пользователя:** один JSON для полной карточки NPC; поддержать как экспорт GURPS Easy, так и внешние JSON с проверкой/преобразованием. Не использовать отдельные JSON-поля для статов, навыков, преимуществ, недостатков, способностей и экипировки.

### Реализация
- UI редактор NPC показывает публичные поля карточки (имя, краткое описание, внешность, роль, фракция, местоположение), заметки GM и один блок «Статы персонажа».
- В блок можно загрузить .json файл или вставить JSON целиком. Размер ограничен 32 КБ; некорректный JSON и не-объектный корень отклоняются.
- Добавлен `app/src/campaign/npc-json.mjs`: распознаёт native GURPS Easy schema и распространённые внешние wrappers (`character`, `character_data`, `data`, `npc`, `sheet`), сохраняет неизвестные поля в едином stat block, не теряя исходные данные.
- GM видит сворачиваемый блок «Статы персонажа · JSON»; player projection не включает stat_block и gm_notes.
- Migration 0027 переносит прежние разрозненные stats/skills/advantages/disadvantages/abilities/equipment/secrets в stat_block и сужает allowlist видимости так, чтобы эти поля нельзя было открыть игрокам.
- API allowlist обновлён под stat_block.
- Добавлены unit tests для native/external import, malformed/oversize JSON, legacy consolidation и public projection.

### Ограничения/следующие улучшения
- Внешний JSON не может быть семантически преобразован в универсальную GURPS-модель без известного формата. Сейчас неизвестные поля сохраняются без потери в stat_block; распознанные атрибуты извлекаются для preview.
- Полный визуальный редактор GURPS-статов внутри карточки и маппинг конкретных сторонних генераторов — отдельные улучшения.
- Старые записи консолидируются миграцией 0027; миграция append-only и не переписывает уже применённые файлы.


### GE-024.4 verification update — 2026-12-24

- Migration 0027 and NPC JSON parser passed the full GitHub Actions run 51652326115 on commit c803376052a142cee51651eaa5d9993d92bf0d95: JavaScript and database jobs PASS. Subsequent GE-027 changes are validated in run 51652431706.
- Manual Chrome role checks for NPC public/private projection are still pending after the user pulls migrations 0027–0028.


## GE-024.5 — открываемый лист NPC (2026-12-24)

- В списке материалов NPC представлен как файловая карточка с иконкой; открытие показывает отдельный лист с разделами GURPS-данных, а не исходный JSON.
- Для внешних JSON используется безопасное универсальное отображение: распознанные группы выводятся в соответствующих разделах, неизвестные поля доступны в «Прочих данных».
- Редактирование импортированного stat block пока выполняется через отдельный JSON-раздел листа. Семантическое преобразование произвольных сторонних схем в нативную GURPS Easy модель не заявляется.
- Секреты хранятся отдельным GM-only полем. Migration 0029 переносит прежние secrets из stat_block и не включает их в player-visible allowlist.
- Полноценная field-by-field редактура внешних схем, portrait upload, а также ручная ролевая приёмка остаются отдельными задачами.
