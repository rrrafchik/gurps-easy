# GE-027 — развитие персонажа и очки персонажа (CP)

**Статус:** модель self-service утверждена; ST/DX/IQ/HT, вторичные характеристики, структурированные навыки и первый срез преимуществ/недостатков реализованы в stacked feature branches. GE-027.7 добавляет read-only историю CP ledger для владельца и GM (GitHub Actions run 52791348877 PASS: 191/191 JS tests, migrations, SQL regression, GE-014). GE-027.5–027.7 ещё требуют локальной/browser acceptance; не считать весь GE-027 закрытым.
**Дата:** 2026-12-24
**Зависимости:** GE-017 rules engine, GE-019 character schema v2, GE-021 character state, campaign permissions.
**Основная ветка:** development.

## Решение от 2026-12-29 — отмена approval workflow

Предыдущие разделы GE-027.3 и ранняя спецификация GE-027.4 описывают историческую модель заявок и согласований. Она **отменена** последующим решением пользователя и заменена спецификацией `GE-027.4-attribute-advancement-design.md`.

С этого решения:
- игрок не подаёт заявки и не ждёт мастера для изменения характеристик;
- повышение сразу списывает CP, понижение не возвращает CP;
- мастер получает уведомление о совершённом изменении, но не подтверждает его;
- GM начисляет CP и при необходимости может отдельно компенсировать ошибку начислением;
- campaign policies `self/approval/disabled` больше не являются частью модели;
- старые pending заявки закрываются как cancelled без исполнения и без изменения CP.

В feature branch migration `0035_unrestricted_player_advancement.sql` заменяет старые request/review RPC непосредственными операциями. Подробные правила, цены, ограничения и тесты описаны в GE-027.4.

## Назначение

Разделить текущие игровые HP/FP, их максимальные значения и экономику развития персонажа. Мастер начисляет CP; игрок самостоятельно повышает/понижает характеристики. Повышения оплачиваются из общего баланса, понижения не возвращают CP. GM получает информационные уведомления, но не согласует каждую операцию.

## Согласованные решения

- CP — отдельный постоянный баланс персонажа: earned, spent, available.
- Начислять CP может GM/пользователь с character.manage.
- Игрок может тратить только CP собственного персонажа.
- Настройка кампании задаёт для категорий self, approval, disabled.
- История начислений/расходов — append-only ledger; ошибочные корректировки должны быть отдельными операциями, не удалением записей.
- Максимальные HP/FP — характеристики персонажа, текущие HP/FP — отдельное игровое состояние.
- HP стоит 2 CP за уровень выше базового ST; FP — 3 CP за уровень выше базового HT. Источник: GURPS Basic Set: Characters, 4e, p. 16; источник принят пользователем в рамках проверенного GE-017 экземпляра.
- Основные и вторичные характеристики используют непосредственные self-service операции. Навыки/преимущества пока не имеют завершённого CP purchase workflow: для них нужны структурированные данные и проверенные цены.

## Реализовано в текущем срезе

- secondary_adjustments добавлен в нормализованную структуру карточки.
- Валидация разрешает HP/FP/Will/Per/Basic Speed/Basic Move adjustment с корректным шагом.
- UI показывает приобретённые вторичные корректировки как read-only и использует их в расчёте производных характеристик.
- Migration 0028 добавляет campaign policy, CP ledger, advancement requests и RPC get_character_point_account, award_character_points, request_character_advancement, review_character_advancement, set_campaign_advancement_policy, purchase_secondary_adjustment.
- Покупка +HP/+FP атомарно списывает CP, обновляет карточку и ограничивает текущее состояние новым максимумом при уменьшении (для реализованной покупки увеличение максимумов не обрезает состояние).
- UI показывает баланс, GM начисляет CP, владелец покупает +1 HP/+1 FP; GM может настраивать политики категорий кампании.

## Границы и открытые вопросы

- UI настроек campaign policies подключён; очередь заявок и транзакционное применение покупок навыков/преимуществ/недостатков ещё не завершены.
- Покупки навыков, преимуществ, недостатков, Will/Per/Basic Speed/Move требуют точных каталогов, уровней, стоимости, prerequisites, campaign restrictions и проверенных источников. Не применять универсальную цену.
- Возврат CP/уменьшение характеристики и коррекция ошибочного начисления требуют отдельной компенсирующей ledger operation.
- Импортированные персонажи с уже повышенными HP/FP требуют ручной миграции/начального баланса; автоматически начислять им CP нельзя.
- Базовый character point total для старых карточек не вычисляется как earned: история до включения ledger неизвестна.
- Self/approval policy defaults to approval when no campaign settings row exists.

## Проверки

- Unit tests: normalization/validation of adjustments, rules costs, JSON import, malformed and oversize inputs.
- SQL regression: GM award, owner balance read, +HP spend, insufficient balance, player self-award denial, stranger denial.
- Must additionally test: FP cost, concurrent double spend, pending request approve/reject, category disabled/self policy, policy update authorization, role changes, and HP/FP current-state maximum consistency.
- Browser acceptance required after migration 0028: GM award, player balance, HP/FP purchases, reload persistence, GM/Player privacy, mobile layout.

## Журнал

### 2026-12-24
- GE-024.4 NPC single JSON stat block is implemented; CI JS test initially exposed whitespace/size validation ordering; fixed by checking byte length before empty input.
- GE-027 foundation added. Do not mark the complete advancement system accepted until policies UI, request queue, additional trait purchases and missing regression cases are implemented.


### CI verification update — 2026-12-24

- JavaScript job PASS; database job PASS (migration apply + complete SQL regression suite), GitHub Actions run 51652431706 on commit 48a4340ab0214d8cb1b4574f0369c48ee1ef77ce.
- SQL regression verifies GM award, owner balance, +HP CP deduction, insufficient balance, player award denial, stranger balance denial and GM policy blocking self-purchase when secondary policy is approval.
- Browser/Chrome verification is not performed. GE-027 remains partially implemented: generic request/review workflow is deliberately not exposed to authenticated users until each purchase can be atomically applied to a real structured character trait.


## GE-027.2 — лист характеристик, компактное состояние и боевой быстрый доступ (2026-12-24)

### Реализованный интерфейсный срез

- Вкладка «Характеристики» переименована в «Характеристики и статы». Основные ST/DX/IQ/HT и производные HP/FP/Will/Per/Basic Speed/Basic Move/Dodge/Basic Lift собраны в одном разделе.
- Для существующего персонажа базовые характеристики доступны для прямой корректировки мастеру; владельцу-игроку они доступны только для просмотра, чтобы не обходить CP ledger. При создании нового персонажа поля остаются редактируемыми.
- Мастер может вручную менять secondary_adjustments. Такие изменения явно помечены как ручные и не списывают CP. Автоматизированные покупки игрока пока ограничены +HP/+FP с установленными ценами 2/3 CP.
- Верхняя панель HP/FP стала компактной: показывает текущее состояние, максимум и доступные CP. Нажатие на CP раскрывает баланс и доступные покупки.
- Баланс CP, начисление мастером и покупки владельца вынесены из отдельной вкладки в независимо раскрываемый блок. Он не зависит от видимости вкладки характеристик.
- Вкладка «Боевые параметры» объединяет боевые показатели и закреплённые характеристики, навыки и оружие. Ссылки быстрого доступа можно добавлять/убирать прямо из разделов характеристик, навыков и снаряжения; список хранится в combat.quick_access и переживает сохранение листа.
- Закреплённые ST/DX/IQ/HT могут запускать self-attribute roll владельцем персонажа через существующий session API; GM может создать запрос с целевым значением из листа.
- Для GM добавлены действия создания запросов «Атака», «Парирование», «Уклонение», «Блок» и запросов по закреплённым навыкам/оружию. GM задаёт целевое число вручную; запрос создаётся в активной игровой сессии через существующий session API.

### Ограничения, которые не следует скрывать

- Полный автоматический расчёт Parry/Block/Dodge с учётом skill level, weapon/shield, encumbrance, advantages и situational modifiers пока не реализован. Защитные целевые числа для запросов задаёт GM.
- Самостоятельный запуск skill/attack rolls игроком из листа не реализован в текущем API. Игрок выполняет бросок по запросу мастера в игровой комнате; кнопки запроса из листа доступны GM.
- Навыки пока являются свободными записями без структурированных уровней/сложности; нельзя автоматически вывести skill target или цену улучшения.
- Покупки ST/DX/IQ/HT, Will/Per/Basic Speed/Move, навыков, преимуществ и недостатков за CP не реализованы. Не добавлять произвольные цены; требуется отдельная проверка каталога GURPS и атомарных серверных операций.
- Уменьшение купленных характеристик и возврат CP не реализованы как ledger compensation; ручная корректировка мастером не равна возврату очков.

### Проверки

- Существующие character-data tests уже покрывают сохранение и валидацию ссылок combat.quick_access, включая отсутствующие и дублирующиеся ID.
- Требуются CI JS/database для этой ветки, а также ручной браузерный smoke: owner, GM, player, скрытая вкладка характеристик, CP award/purchase, reload persistence, mobile layout и активная/неактивная сессия для боевых запросов.
- GE-027 остаётся частично реализованным; этот UI-срез не закрывает полный advancement catalog и боевую автоматику.


### Merge and CI verification — 2026-12-24

- PR #2 merged into `development`; merge commit: `cb0ec851dbe6c17a78fc874eca5386d5967cfb03`.
- GitHub Actions run `51657526303` on PR head `346f9f5567c82e4583ca6a728ca24850952882b6`: JavaScript syntax PASS, 178 unit tests PASS, all migrations PASS, SQL regression PASS.
- No database migration was introduced by GE-027.2.
- Browser acceptance remains pending; do not mark GE-027 complete.

## GE-027.3 — заявки на повышение вторичных характеристик (2026-12-25)

### Согласованное поведение

- Игрок видит итоговые HP, FP, Волю, Восприятие, Basic Speed и Basic Move; прямое редактирование вторичных характеристик ему недоступно.
- Для каждой из шести характеристик игрок может отправить заявку на одно следующее повышение. Значение, шаг и цена рассчитываются на сервере, а не принимаются от клиента.
- Шаги и цены: HP +1 / 2 CP; FP +1 / 3 CP; Will +1 / 5 CP; Per +1 / 5 CP; Basic Speed +0.25 / 5 CP; Basic Move +1 / 5 CP. Цены соответствуют существующему rules engine и GE-017; ссылки и статус проверки правил остаются в GE-017.
- Создание заявки не списывает CP. Одновременно может существовать только одна ожидающая заявка на конкретную вторичную характеристику персонажа.
- Мастер видит очередь ожидающих заявок в контексте страницы игровой комнаты кампании: персонаж, характеристика, старое и новое значение, стоимость и текущий баланс. Мастер может одобрить или отклонить заявку.
- Одобрение блокирует персонажа и заявку, повторно проверяет прежнее значение и актуальный баланс, затем одной транзакцией обновляет `secondary_adjustments`, списывает CP в ledger и закрывает заявку. Отклонение не списывает CP.
- Владелец и мастер видят историю заявок в карточке персонажа.
- Ручная корректировка мастером хранится отдельно в `secondary_manual_adjustments`; оплаченные улучшения хранятся в `secondary_adjustments`. Итоговые вторичные характеристики рассчитываются как сумма базового значения, оплаченной и ручной корректировок. Ручная корректировка не списывает CP и не создаёт запись о покупке.
- Серверный trigger блокирует владельцу прямое изменение как `secondary_adjustments`, так и `secondary_manual_adjustments` через обычный PATCH. При сравнении учитываются нулевые значения по умолчанию, чтобы нормализация старых листов не блокировала обычное сохранение. Прямой RPC мгновенной покупки HP/FP отозван у authenticated.

### Серверные объекты

- Append-only migration: `0030_secondary_advancement_requests.sql`. Дополнительная migration `0031_character_state_adjusted_maxima.sql` синхронизирует максимумы HP/FP в GM-обзоре группы с оплаченными и ручными корректировками.
- Структурированный snapshot в `character_advancement_requests`: stat key, прежняя/запрошенная корректировка и прежнее/запрошенное итоговое значение.
- RPC: `request_secondary_character_advancement`, `list_campaign_secondary_advancement_requests`, `list_character_secondary_advancement_requests`, `review_secondary_character_advancement`.
- Уникальный partial index не допускает дублирующие pending заявки на одну характеристику.
- Одобрение повторно проверяет не только корректировку, но и итоговое значение: изменение ST/DX/IQ/HT делает заявку устаревшей.
- Предыдущий общий request/review workflow не используется для этих шести улучшений; клиенту открыты только специализированные RPC.

### Уведомления и ограничение первой версии

- Очередь мастера показывается в комнате конкретной кампании, загружается при открытии, обновляется вручную и автоматически опрашивается раз в 30 секунд, пока открыта страница этой кампании. В скрытой вкладке опрос приостанавливается. Это контекстное уведомление внутри кампании, не глобальное.
- Push/realtime-уведомления в фоне, когда мастер/игрок находится вне соответствующей страницы или закрыл браузер, пока не реализованы. Не заявлять их как готовые.
- История заявок и баланс CP игрока автоматически обновляются раз в 30 секунд, пока открыт лист его персонажа; в скрытой вкладке опрос приостанавливается. Если лист закрыт, результат будет виден при следующем открытии. Отдельный push игроку пока отсутствует.
- Заявки не резервируют и не списывают CP. При нескольких разных pending заявках каждая проверяет текущий баланс при подаче, а мастер повторно проверяет его при одобрении. Поэтому более поздняя заявка может потребовать отказа, если CP уже потрачены на другую покупку.
- Старая campaign policy `secondary=self` автоматически преобразуется в `approval`; API больше не позволяет включить самостоятельную покупку вторичных характеристик. Этот этап всегда использует подтверждение мастера. Политика `disabled` продолжает запрещать заявки.
- В рамках этапа не реализованы улучшения ST/DX/IQ/HT, навыков, преимуществ, недостатков и способностей.
- Уменьшение характеристики и возврат CP не поддерживаются.

### Проверки и статус

- Добавлены SQL regression cases для pending без списания, duplicate request, запрета прямого owner PATCH обоих полей корректировок, GM inbox, approval, списания по цене, применения повышения, шага Basic Speed, stale request после ручной корректировки, rejection без списания, исчерпания CP между двумя одобрениями и отказа постороннему.
- JS API tests проверяют новые RPC маршруты и локальную валидацию.
- CI проверяется для этого исправляющего PR. По сообщению пользователя, ручная desktop-проверка ролей Owner/GM/Player проведена; мобильная проверка остаётся открытой. Отдельно нужно применить миграции на локальном Supabase и проверить мобильные ширины.

### Follow-up: GE-027.3.1 — согласование максимумов и мобильной раскладки

- Максимумы HP/FP в верхней панели листа теперь учитывают базовое ST/HT, оплаченные улучшения и ручные корректировки GM.
- GM-обзор HP/FP кампании больше не показывает только базовые максимумы: migration `0031_character_state_adjusted_maxima.sql` добавляет оба слоя корректировок в значения maximum_hp/maximum_fp.
- SQL regression test проверяет максимум HP 16 и FP 13 при тестовых базовых и дополнительных значениях.
- На узких экранах карточки вторичных характеристик переходят на две колонки, а при ширине до 380 px — на одну; кнопки заявок растягиваются по ширине, история заявок и очередь GM перестраиваются вертикально.
- Это CSS/SQL улучшение не является подтверждением реальной мобильной браузерной приёмки: её нужно провести после обновления локального приложения.


## GE-027.3.2 — серверная целостность развития персонажа (2026-12-29)

**Статус:** реализовано в отдельной ветке; GitHub Actions CI PASS. Не влито в `development`. Локальная Supabase/PostgREST и браузерная приёмка ещё не выполнены.

### Исправления

- Append-only migration `0032_character_progression_integrity.sql` расширяет серверную защиту:
  - игрок не может создать персонажа с ненулевыми `secondary_adjustments` или `secondary_manual_adjustments`;
  - игрок не может напрямую менять ST/DX/IQ/HT существующего персонажа через PATCH `data`;
  - игрок не может менять оплаченные и ручные secondary-корректировки напрямую;
  - обычное сохранение нулевых значений и редактирование разрешённых полей `name`/`concept` сохраняются;
  - мастер с `character.manage` сохраняет возможность ручных корректировок и управления базовыми характеристиками.
- SQL request/review расчёты Basic Move теперь сначала применяют базовую формулу Basic Speed и обе корректировки Basic Speed (оплаченные и ручные), затем берут floor и добавляют обе корректировки Basic Move. Это совпадает с логикой rules engine.
- `get_character_sheet` удаляет `secondary_adjustments` и `secondary_manual_adjustments` из ответа участника кампании, если скрыт раздел `attributes`. Владелец и GM сохраняют полный доступ согласно прежней модели прав.

### Границы

- Навыки остаются свободными записями без структурированных уровней, сложности и цены CP. Поэтому этот этап не вводит серверную блокировку их редактирования и не притворяется, что для них уже реализована система покупки.
- Создание персонажа по-прежнему позволяет задать исходные ST/DX/IQ/HT. Защита относится к прямому изменению базовых характеристик уже существующего персонажа.
- Диапазоны текущих HP/FP не менялись: отдельное решение должно учитывать отрицательные HP и реальные правила состояния GURPS.

### Регрессионные проверки

- SQL: блокировка INSERT с ненулевыми paid/manual secondary adjustments; блокировка прямого PATCH ST; разрешённое редактирование name/concept; Basic Move при ненулевых Basic Speed paid/manual adjustments и ручном Basic Move; stale request при изменении Basic Speed, которое меняет итоговый Basic Move; отсутствие secondary-полей в скрытом RPC-ответе.
- JS: Basic Move с Basic Speed adjustments +0.25, +0.5 и +0.75, включая переход через целое и дополнительную корректировку Basic Move.
- GitHub Actions run `52583279751` на head commit `274e1e426e62ecc8f193e3204d683a901fd2c6d4`: JavaScript syntax PASS, `180/180` unit tests PASS, миграции применены PASS, полный SQL regression suite PASS на PostgreSQL 17 с проектным Supabase compatibility shim.
- Это не подтверждает полную совместимость с реальным Supabase/PostgREST и не заменяет локальную браузерную проверку.

### Git

- Feature branch: `ge-027-3-2-integrity`.
- Draft PR #5: https://github.com/rrrafchik/gurps-easy/pull/5.
- PR не слит; `development` не изменялась.


## Security follow-up — obsolete generic advancement RPCs (2026-12-29)

The active `app/` API uses only the specialized GE-027.3 secondary-advancement RPCs. The older generic functions from migration `0028_character_advancement_ledger.sql` are not called by the active client. In particular, `request_character_advancement` accepts a caller-supplied CP cost and records a spend without applying a structured improvement. Migration `0033_legacy_advancement_rpc_hardening.sql` therefore revokes client EXECUTE from the following legacy RPCs:

- `list_character_advancement_requests(uuid)`
- `request_character_advancement(uuid,text,integer,text)`
- `review_character_advancement(uuid,boolean)`

Trusted `service_role` execution is retained explicitly. The current GE-027.3 RPCs are unchanged. Regression coverage is in `supabase/tests/16_legacy_advancement_rpc_privileges.sql` and GE-014's allowlist audit.


## GE-027.5 — structured skill advancement (2026-12-29)

Implemented in feature branch ge-027-5-skill-advancement, stacked on GE-027.4:
- GURPS Basic Set p. 170 skill cost table implemented for Easy/Average/Hard/Very Hard; controlling attributes ST/DX/IQ/HT/Will/Per.
- Character skill entries now support difficulty, controlling attribute and invested points. Legacy free-text entries remain intact and require explicit setup before the first purchase.
- Player buys or lowers one relative skill level immediately. The server calculates the marginal CP cost and records it in the shared immutable ledger. Decreases never refund CP; repurchases cost CP again.
- GM gets a campaign notification; active-session changes are recorded in the session journal.
- A transaction-scoped skill write permit protects progression metadata from direct REST PATCH. Skill name and notes remain editable.
- Default-based skill calculations, techniques, Talents/Advantages modifiers, wildcard skills and familiarity remain out of scope. The current level is a base level only; UI warns about these limits.
- Migration 0036 and SQL regression test 18 added. GitHub Actions run 52604126110 PASS (JS, migrations, SQL regression suite, GE-014). Local migration and browser acceptance are pending. The user's Russian Basic Set pp.168–170 still needs page-level verification.


### GE-027.6 — преимущества и недостатки

В stacked branch `ge-027-6-traits-design` реализован первый срез:
- GM управляет campaign trait catalog через отдельные RPC; цена задаётся на серверной стороне (fixed/per-level).
- Игрок сразу покупает преимущества за CP, понижает их без возврата, добавляет недостатки без CP-кредита и оплачивает buy-off недостатков из общего CP-баланса.
- Catalog-backed progression защищён transaction-scoped permits и idempotency.
- GM notifications и active-session journal получают события изменения черт.
- Variable cost, enhancements/limitations, prerequisites, автоматические эффекты и Disadvantage Limit пока не реализованы.
- Migration `0037_campaign_trait_advancement.sql`, SQL regression test 19.
- CI, локальная Supabase/PostgREST и браузерная Owner/GM/Player приёмка pending.


## Последующие вертикальные срезы GE-027.5–GE-027.7 (2026-12-30)

- **GE-027.5:** структурированные навыки и серверная цена по Skill Cost Table, CP ledger, idempotency, GM notifications и session journal. Подробности: [GE-027.5-skill-advancement.md](GE-027.5-skill-advancement.md).
- **GE-027.6:** campaign trait catalog, fixed/per-level преимущества и недостатки, no-refund decreases, disadvantage buy-off за CP, уведомления и session journal. Variable cost, enhancements/limitations, prerequisites и автоматические эффекты пока не реализованы. Подробности: [GE-027.6-traits-design.md](GE-027.6-traits-design.md).
- **GE-027.7:** последние 50 CP ledger операций показываются владельцу персонажа и GM; другая роль не получает историю. Подробности: [GE-027.7-cp-ledger-history.md](GE-027.7-cp-ledger-history.md).

Все новые SQL изменения append-only. До локальной и браузерной приёмки текущие feature branches не считать production-ready; не выполнять destructive migration или merge в development без отдельного согласования.


## GE-027.8 — enhancements и limitations преимуществ (2026-12-30)

- Добавлена серверная модель разрешённых кампанией модификаторов преимуществ: enhancement/limitation IDs, названия, проценты и источники задаёт GM.
- Игрок выбирает только разрешённые варианты. Сервер суммирует net modifier, применяет округление вверх, ограничение limitations −80% и списывает разницу между итоговыми ценами уровней.
- Набор модификаторов фиксируется при первой покупке; его нельзя подменить через повторную RPC или изменить после использования записи каталога.
- Снижение/удаление преимущества не возвращает CP; недостатки продолжают использовать прежнюю семантику.
- Variable cost, modifiers для недостатков, special modifiers, prerequisites, Disadvantage Limit и автоматические эффекты не реализованы.
- Migration 0039 append-only. Полный тестовый цикл отложен пользователем; tests added, not run.
- Источник: *Basic Set: Characters*, p. 101; английская копия предварительно сверена, русский экземпляр страницы ещё требует сверки.

Подробности: [GE-027.8-trait-modifiers.md](GE-027.8-trait-modifiers.md).


## GE-027.9 — постоянная история черт (2026-12-30)

Добавлена append-only таблица `character_trait_history` и read-only RPC `list_character_trait_history`. История фиксирует все catalog-backed изменения преимуществ/недостатков, включая операции без CP movement, и не дублирует записи при idempotent retry. Владелец и GM видят историю на листе персонажа; другие участники не имеют доступа. Trigger создаёт запись в той же транзакции, что и завершение progression operation. Tests added, not run by user request.

Подробности: [GE-027.9-trait-history.md](GE-027.9-trait-history.md).


## GE-027.10 — требования и несовместимости черт (2026-12-30)

Каталог кампании поддерживает GM-defined prerequisites и incompatibilities. Проверка выполняется серверным trigger-ом при каждом изменении catalog-backed черт, включая снятие prerequisite; циклы и ретроактивное изменение ограничений после покупки запрещены. Это campaign-specific policy, не универсальная механика Basic Set. Подробности: [GE-027.10-trait-prerequisites.md](GE-027.10-trait-prerequisites.md).


**GE-027.10 уточнение:** мастер может свободно менять campaign-defined prerequisites и incompatibilities в любое время. Платформа не вводит блокировку каталога после покупки или отдельную процедуру согласования между мастером и игроком; договорённости по уже созданным персонажам остаются за игровым столом.


**GE-027.10 уточнение:** prerequisites и incompatibilities черт — только информационные подсказки. Они не блокируют покупки, повышения, понижения или снятие; договорённости по их применению остаются между игроком и мастером.
