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
  - Basic Lift = ST × ST / 5 lb.
- Explicit purchased adjustments:
  - HP: ±2 points per ±1;
  - Will: ±5 points per ±1;
  - Per: ±5 points per ±1;
  - FP: ±3 points per ±1;
  - Basic Speed: ±5 points per ±0.25;
  - Basic Move: ±5 points per ±1.

Basic Lift is returned as an exact numeric value in pounds. Presentation rounding is not performed by the rules module. Damage (thrust/swing), encumbrance, racial/size exceptions, Lifting ST, Striking ST, Combat Reflexes, encumbrance modifiers to Dodge, and other trait-derived effects are out of scope for this first slice.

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

## GE-017.2 — proposed next slices (not yet implemented)

1. Damage table lookup (ST → thrust/swing), with table data transcribed and double-checked against *Basic Set: Characters*, p. 16.
2. Basic Lift display rounding and encumbrance levels, cross-checked against pp. 17 and related rules.
3. Trait effects and racial templates as explicit modifiers, only after each effect has a verified source and tests.
4. Integration with character editor, keeping derived values read-only and displaying calculation breakdowns.

## Acceptance criteria for GE-017.1

- [x] Pure functions, isolated from application and database layers.
- [x] Sources and verification limitations documented.
- [x] Unit tests for normal, boundary, negative, and invalid inputs.
- [ ] CI green on current development HEAD.
- [ ] Complete Basic Set page-level cross-check.
- [ ] UI integration and browser smoke test.

GE-017.1 is implemented but not accepted as production rules until the outstanding verification and integration criteria are complete.
