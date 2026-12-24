# GE-027 — развитие персонажа и очки персонажа (CP)

**Статус:** частично реализовано; расширение до полноценной системы навыков/преимуществ остаётся открытым.
**Дата:** 2026-12-24
**Зависимости:** GE-017 rules engine, GE-019 character schema v2, GE-021 character state, campaign permissions.
**Основная ветка:** development.

## Назначение

Разделить текущие игровые HP/FP, их максимальные значения и экономику развития персонажа. Мастер начисляет CP; игрок тратит доступные CP на разрешённые улучшения; категории кампании могут требовать одобрения GM или быть запрещены.

## Согласованные решения

- CP — отдельный постоянный баланс персонажа: earned, spent, available.
- Начислять CP может GM/пользователь с character.manage.
- Игрок может тратить только CP собственного персонажа.
- Настройка кампании задаёт для категорий self, approval, disabled.
- История начислений/расходов — append-only ledger; ошибочные корректировки должны быть отдельными операциями, не удалением записей.
- Максимальные HP/FP — характеристики персонажа, текущие HP/FP — отдельное игровое состояние.
- HP стоит 2 CP за уровень выше базового ST; FP — 3 CP за уровень выше базового HT. Источник: GURPS Basic Set: Characters, 4e, p. 16; источник принят пользователем в рамках проверенного GE-017 экземпляра.
- Первым автоматизированным улучшением являются +HP и +FP. Остальные категории используют request/approval flow, пока не готовы каталоги и расчёты правил.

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
