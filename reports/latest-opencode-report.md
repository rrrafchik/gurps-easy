# GE-019.7 — character state model and API

## Task and result

- **Repository / branch:** `rrrafchik/gurps-easy`, `development`.
- **Starting commit:** `754408e23ed30aa91968d1b7e5ba3a4bc07aa2a5`.
- **Task:** persist current character state separately from permanent character data, with permission checks and optimistic versioning.
- **Result:** implementation and local migration application are complete; checks pass. Commit and CI publication are pending.

## Implementation

- Added `character_states`, one row per character, with `current_hp`, `current_fp`, version, body state JSON and conditions JSON.
- Existing characters receive an initial row through append-only migration 0019. New characters receive one in the same transaction through a trigger. Initial HP/FP use ST/HT; no added modifiers or gameplay rules are inferred.
- Client table access is revoked. Filtered read and version-checked write RPCs enforce character ownership or campaign `character.manage` permission.
- Readers only get HP/FP when attributes are visible; body state and conditions follow combat visibility. State changes do not modify character data or character version.
- Added pure state validation/initialization and a focused state API module.

## Checks

- `node --test app/tests/*.test.mjs` — 124/124 passed.
- Node syntax checks for all app source and test modules — passed.
- `supabase/tests/run-tests.ps1` — all SQL tests passed on migrations 0001–0019, including initial values, version conflicts, read privacy, update authorization, and separation from character data.
- Read-only GE-014 effective privilege audit against local Supabase — passed.
- Local Supabase reports migrations 0001–0019 applied.
- `git diff --check` — passed.

## Files

- New `app/src/state/character-state.mjs` and `app/src/api/character-state-api.mjs`
- New tests `app/tests/character-state.test.mjs` and `app/tests/character-state-api.test.mjs`
- New migrations `0018_character_states.sql` and `0019_backfill_character_states.sql`
- New SQL tests `supabase/tests/10_character_states.sql`; updated GE-014 and RPC allowlists
- Updated GE-019 architecture, central diary, and project status

## Next

Finish GE-019.8 session/event model and GE-019.9 integration/compatibility checks, then continue the full GE-020 recovery repair and ordinary Mailpit click verification.
