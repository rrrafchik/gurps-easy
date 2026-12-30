# GE-017 — GURPS 4e rules engine

## Purpose and boundaries

GE-017 is a standalone rules module for GURPS Fourth Edition. It must remain pure JavaScript: no DOM, Supabase, network calls, UI state, or persistence. UI and API layers may call it, but it must not depend on them.

The engine calculates rules, not campaign-specific house rules. Every optional adjustment must be explicit input. No silent defaults for advantages, disadvantages, racial templates, equipment, encumbrance, combat conditions, or optional rules.

## GE-017.1 — first implemented slice

### Supported

- Basic attributes ST, DX, IQ, HT.
- Attribute point costs relative to score 10.
- Secondary characteristics:
  - HP = ST;
  - Will = IQ;
  - Per = IQ;
  - FP = HT;
  - Basic Speed = (HT + DX) / 4;
  - Basic Move = floor(Basic Speed);
  - Dodge = floor(Basic Speed + 3);
  - Basic Lift = ST × ST / 5 lb., rounded to the nearest whole pound when 10 lb. or more; below 10 lb. the displayed table retains tenths.
- Explicit purchased adjustments:
  - HP: ±2 points per ±1;
  - Will: ±5 points per ±1;
  - Per: ±5 points per ±1;
  - FP: ±3 points per ±1;
  - Basic Speed: ±5 points per ±0.25;
  - Basic Move: ±5 points per ±1.

Basic Lift is returned as an exact numeric value in pounds. Presentation rounding is not performed by the rules module. Damage (thrust/swing) and encumbrance are implemented in GE-017.2. Racial/size exceptions, Lifting ST, Striking ST, Combat Reflexes, and other trait-derived effects remain out of scope.

### Data contract

`calculateAttributePointCost({st, dx, iq, ht})`

`calculateSecondaryCharacteristics({st, dx, iq, ht}, adjustments?)`

`calculateSecondaryAdjustmentPointCost(adjustments?)`

All four base attributes must be finite integers. Secondary adjustments must be integers except Basic Speed, which must use 0.25 increments. Unknown adjustment keys are rejected.

### Rule references and verification status

1. *GURPS Basic Set: Characters*, 4th Edition, pp. 14–15 — four basic attributes and attribute point costs. **Status:** visually cross-checked against the user-provided Russian-language Fourth Edition copy; the user explicitly guarantees the reliability of this copy. Attribute cost rates are also independently corroborated by the publisher's *GURPS Update*, p. 2.
2. *GURPS Basic Set: Characters*, 4th Edition, pp. 15–17 — secondary characteristics, Basic Lift, and damage/encumbrance tables. **Status:** visually cross-checked against the user-provided copy and accepted by the user as reliable. The publisher's *GURPS Update*, p. 3 and publisher-hosted *GURPS Lite* independently corroborate the implemented formula subset and ST 1–20/encumbrance rules. This is user-attested source verification, not an independent bibliographic authentication of the translation.
3. *GURPS Update*, Steve Jackson Games, pp. 2–3 — official publisher conversion/reference document. This is corroborating material, not a substitute for the Fourth Edition Basic Set.
4. *GURPS Basic Set, Fourth Edition Revised*, Steve Jackson Games/Warehouse 23, announcement dated 2026-07-28 — the publisher states that the revision changes wording for FAQs, clarity, errata, and sensitivity, but makes no changes to rules or page references. This confirms that the existing Basic Set page references remain current; it is not itself a line-by-line rules citation.
5. *GURPS Lite*, Fourth Edition, Steve Jackson Games, Portuguese edition hosted on `sjgames.com`, pp. 5–6 and 22 — an authorized publisher-hosted abridged reference. It independently prints the damage rows ST 1–20, Basic Lift in metric, the derived secondary-characteristic formulas, and all five encumbrance bands with Move multipliers, Dodge penalties, flooring, and minimum 1. Its scope is limited: it does not provide the full Basic Set or the high-ST damage rows.

Official publisher references: [GURPS Update PDF](https://www.sjgames.com/gurps/resources/4eupdate.pdf); [GURPS Lite 4e Portuguese PDF](https://www.sjgames.com/ill/img/retailerimages/Munchkin%20OTD/Game%20Support/GURPS/GURPS_Lite_Portuguese_Fourth_Edition.pdf); [Fourth Edition Revised announcement](https://warehouse23.com/blogs/news/pre-order-today-i-gurps-basic-set-fourth-edition-revised-i-gurps-basic-set-fourth-edition-revised); [GURPS 4e character sheet](https://www.sjgames.com/gurps/books/girlgenius/girl-genius-rpg-character-sheet.pdf).

Page-level cross-check for the implemented damage and encumbrance rules: *GURPS Basic Set: Characters*, 4th Edition, pp. 15–17. The accessible text was inspected in a third-party-hosted scan of the 4th Edition, 3rd Printing (2008); it identifies the title, publisher, edition, and page content. **Verification status:** formulas and table entries were checked against this scan; because the scan is not hosted by the publisher, the source provenance is recorded as secondary-hosted primary text, not an official publisher URL. A publisher-hosted complete Basic Set reference remains unavailable.

The official 2024, 10th-printing *Characters* preview available through DriveThruRPG identifies the current 4e book and shows the table of contents, index, and character sheet, but the available text does not expose the rules on pp. 14–17. The SJ Games-hosted `characters.pdf` likewise exposes its index rather than the needed rules pages. Do not mark direct publisher-text verification complete solely because a table of contents lists those sections. The 2026 revised Basic Set keeps the same rule and page references, but its FAQ/errata wording updates still make the revised text the preferred final reference.

**Source review on 2026-12-20:** the official *GURPS Update* pp. 2–3 corroborates attribute costs and the secondary formulas; publisher-hosted 4e *GURPS Lite* pp. 5–6 and 22 confirms damage rows ST 1–20, secondary formulas, Basic Lift, and the five encumbrance bands; an official SJ Games character sheet independently shows Basic Lift and the encumbrance rows. The publisher's revised-edition announcement says the rules and page references did not change. The full Basic Set pp. 14–17 are not exposed in the available official previews. Exact Damage Table entries above ST 20 and the precise Basic Lift rounding rule were checked against the third-party-hosted scan and visually cross-checked against the user-provided Fourth Edition copy. On 2026-12-20, the user explicitly guaranteed the reliability of that copy. The project accepts this as **user-attested source verification**; no rules mismatch was found. This is not a claim of independent publisher authentication for the Russian translation.

**Cross-check and acceptance on 2026-12-20:** the user-provided local Russian-language Basic Set PDF labels itself *Fourth Edition* and reproduces the relevant printed pages 14–17. The attribute costs, Basic Lift example/rounding, damage table through ST 100, and encumbrance material agree with the implementation and the previously inspected scan. The user has explicitly guaranteed the reliability of the provided copy. This satisfies the project's source-verification requirement for the implemented GE-017 scope. The edition/provenance remains described accurately: it is a Russian translation with volunteer credits, and the user's guarantee is recorded rather than presented as independent bibliographic authentication.

### Implemented files

- `app/src/rules/gurps4e-character.mjs`
- `app/tests/gurps4e-character.test.mjs`

### Test coverage

- Average attributes and zero point cost.
- Positive and negative attribute deltas.
- Derived values for average and changed attributes.
- Explicit secondary adjustments.
- Adjustment point costs, including negative values.
- Rejection of fractional base attributes, non-finite numbers, unknown fields, invalid adjustment increments.

## GE-017.2 — implemented slice

- `calculateBasicDamage(st)` returns thrust/swing dice-add expressions from the Damage Table (p. 16). For ST 41–44 and subsequent gaps between five-point table rows, the implementation uses the lower listed row; this interpolation policy should be treated as an explicit lookup convention and reviewed against table presentation.
- ST above 100 adds 1d to both damage values per full 10 ST, as stated on p. 15.
- Basic Lift display rounding follows p. 15: nearest whole pound at 10 lb. or above; values below 10 lb. retain tenths as shown by the p. 17 table.
- `calculateEncumbrance({basicLift, carriedWeight, basicMove, dodge})` applies the five Basic Set levels, Move multipliers, Dodge penalties, flooring, and minimum 1. Above 10×BL the result marks `withinMaximum: false` and clamps displayed Move/Dodge to 1; the source notes that carrying more than 10×BL is beyond the Extra-Heavy threshold, so this is a UI guard rather than a full lifting rule.

## GE-017.3 — equipment weight and automatic encumbrance (implemented slice)

- Added `summarizeEquipmentWeight(entries)`: sums explicitly recorded equipment weights in pounds, reports missing carried-item weights, and separates carried from stowed inventory.
- Equipment `weight` is an optional non-negative finite number in pounds and represents the entry's total mass, not a per-unit value.
- Equipment `carried` is an optional boolean. `false` means stored/not carried and excludes the item from encumbrance. `true` means carried. Missing `carried` is treated as `true` for compatibility with existing records.
- Missing weight blocks encumbrance only for carried items. Stowed items may have unknown mass without affecting current load.
- The equipment editor accepts mass in pounds and provides a «Персонаж несёт этот предмет» checkbox. Combat parameters show carried mass, count of stowed entries, and encumbrance-derived Move/Dodge.
- No database migration is required: structured entries preserve additional JSON properties.
- Quantity, armor/weapon-specific fields, trait effects, and racial templates remain out of scope pending separate design and source verification.

### GE-017.3 verification status

- [x] Pure equipment-weight aggregation function.
- [x] Reject malformed entries, negative weights, and non-numeric weights.
- [x] Distinguish explicit zero weight from omitted weight.
- [x] Preserve legacy equipment entries with no weight or carried flag.
- [x] Exclude stowed equipment from carried weight; legacy entries default to carried.
- [x] Permit unknown weight on stowed entries without blocking encumbrance.
- [x] Connect carried mass to encumbrance display.
- [x] Verify GitHub Actions for published `development` commit `88627176c704267ff5a9fd1171cfa8fc8a45082e` (run 50636102855; JavaScript and database jobs succeeded).
- [x] Current CI after GE-017.3 acceptance and GE-019 changes: `33b991c9d6a399b1d7d3c3c8f35d9403e35ad3d9`, run 50640127020; JavaScript and database jobs succeeded.
- [x] Browser smoke test on local Supabase — **PASS, user-confirmed** (2026-12-20). Checked creating and saving the character, carried items, stowed item exclusion, unknown carried weight, combat summary and reopening saved data. Initial observed values included 8 lb carried with Basic Lift 20 lb and no encumbrance. Local test character: `5a7ab171-dd35-47dc-bb88-38f620f04d3f`.
- [x] Carried/not-carried toggle decision: implemented as an explicit checkbox in the equipment editor; missing `carried` remains `true` for compatibility with existing records.

## Acceptance criteria for GE-017.1

- [x] Pure functions, isolated from application and database layers.
- [x] Sources and verification limitations documented.
- [x] Unit tests for normal, boundary, negative, and invalid inputs.
- [x] CI green for the current implemented HEAD at the time of this update (run 49097144450; later commits trigger a new run).
- [x] Basic Set pp. 15–17 page-level cross-check against an accessible scan; publisher-hosted full text remains unavailable.
- [x] Live derived-stat UI integration in the attributes tab.
- [x] Combat-tab integration and browser smoke test (user-confirmed 2026-12-20).

GE-017.1 is accepted for the implemented scope: its source cross-check was completed against the user-provided Basic Set pages 14–17, whose reliability the user explicitly guaranteed, and integration/browser checks are complete. This acceptance does not extend to unimplemented exceptions or traits listed above as out of scope.


## GE-027.5 — Skill Cost Table and relative skill level

Source: GURPS Basic Set: Characters, Fourth Edition, pp. 168–170:
- p. 168 describes ST-, DX-, IQ-, HT-, Perception- and Will-based skills.
- p. 170 contains the Skill Cost Table and states that improvement cost is the difference between the cost of the desired and current skill level.

The current implementation supports difficulty classes Easy/Average/Hard/Very Hard and controlling attributes ST/DX/IQ/HT/Will/Per. Relative level at 1 CP is respectively Attribute+0, Attribute−1, Attribute−2, Attribute−3. Total costs then progress 1, 2, 4, 8, 12, 16, 20, 24… CP. A purchased level is recalculated from the current controlling attribute, so raising the attribute increases all skills based on it without a separate skill purchase.

Will/Per controlling values use IQ plus the existing secondary adjustments.

**Verification status:** the table was cross-checked against an accessible English Basic Set scan for this implementation. The user's Russian copy has not yet been checked on pp. 168–170. Default-based skill calculations, techniques, Talents/Advantages bonuses, wildcard skills, familiarity and situational modifiers are not part of GE-027.5; the UI warns that current skill levels are base values only.


## GE-017.4 — modified advantage cost (GE-027.8)

Added pure functions:
- `calculateModifiedTraitCost(baseCost, level, netModifierPercent)`;
- `calculateModifiedTraitLevelCost(baseCost, currentLevel, nextLevel, netModifierPercent)`.

Source: *GURPS Basic Set: Characters*, Fourth Edition, p. 101 — enhancement/limitation percentage arithmetic, upward rounding to whole CP, and the −80% total limitation cap. **Verification status:** preliminary cross-check against the accessible English copy; the corresponding page in the user's Russian copy still requires verification. The application adds a technical +1000% cap on total enhancements as an explicit platform guardrail, not a GURPS rule.

The helpers calculate point cost only. They do not apply trait effects, validate prerequisites, or infer any combat/attribute bonuses. Modifier definitions are campaign-specific and come from the trusted GM catalog; the rules module does not own a catalogue of advantages or modifiers.
