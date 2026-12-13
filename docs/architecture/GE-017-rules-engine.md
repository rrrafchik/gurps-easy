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

1. *GURPS Basic Set: Characters*, 4th Edition, pp. 14–15 — four basic attributes and attribute point costs. **Status:** exact page reference identified; attribute cost rates independently corroborated by the publisher's *GURPS Update*, p. 2. A final line-by-line check against the complete Basic Set text is still pending.
2. *GURPS Basic Set: Characters*, 4th Edition, pp. 15–17 — secondary characteristics, Basic Lift, and damage/encumbrance tables. **Status:** page reference identified; the publisher's *GURPS Update*, p. 3 corroborates the implemented secondary formulas and adjustment costs. Full Basic Set text still needs direct cross-check for final acceptance.
3. *GURPS Update*, Steve Jackson Games, pp. 2–3 — official publisher conversion/reference document. This is corroborating material, not a substitute for the Fourth Edition Basic Set.

Official publisher reference: https://www.sjgames.com/gurps/resources/4eupdate.pdf

Page-level cross-check for the implemented damage and encumbrance rules: *GURPS Basic Set: Characters*, 4th Edition, pp. 15–17. The accessible text was inspected in a third-party-hosted scan of the 4th Edition, 3rd Printing (2008); it identifies the title, publisher, edition, and page content. **Verification status:** formulas and table entries were checked against this scan; because the scan is not hosted by the publisher, the source provenance is recorded as secondary-hosted primary text, not an official publisher URL. A publisher-hosted complete Basic Set reference remains unavailable.

The 20-page Basic Set preview currently available to this project contains front matter and does not expose the full rules text on pp. 14–17. Do not mark the Basic Set page-level verification complete solely because its table of contents lists those sections.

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

## GE-017.3 — proposed next slices

1. Integrate thrust/swing into the character sheet and combat tab.
2. Add equipment weight aggregation and automatic carried-weight/encumbrance calculation.
3. Add trait effects and racial templates as explicit modifiers only after each effect has a verified source and tests.

## Acceptance criteria for GE-017.1

- [x] Pure functions, isolated from application and database layers.
- [x] Sources and verification limitations documented.
- [x] Unit tests for normal, boundary, negative, and invalid inputs.
- [x] CI green for the current implemented HEAD at the time of this update (run 49097144450; later commits trigger a new run).
- [x] Basic Set pp. 15–17 page-level cross-check against an accessible scan; publisher-hosted full text remains unavailable.
- [x] Live derived-stat UI integration in the attributes tab.
- [ ] Combat-tab integration and browser smoke test.

GE-017.1 is implemented but not accepted as production rules until the outstanding verification and integration criteria are complete.
