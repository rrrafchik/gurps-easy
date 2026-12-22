# GE-024 — Общая библиотека материалов кампании

**Статус:** спецификация подготовлена; реализация не начата.  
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
