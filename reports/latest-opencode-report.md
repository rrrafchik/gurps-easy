# GE-019.9 — integration and compatibility checks

## Task and result

- **Repository / branch:** `rrrafchik/gurps-easy`, `development`.
- **Starting commit:** `3cf4580692ccf4b7a039466063670c284619de6d` (GE-019.8 CI run 50646770404 passed).
- **Task:** verify the state, session, event, privacy, and legacy compatibility boundaries together.
- **Result:** expanded the SQL integration scenario to create a character, initialize/update its separate state, start a session, write an event snapshot, remove its weapon from the permanent sheet, append a cancellation event, and confirm the current state and historical snapshot are preserved. Added explicit player denials for creating sessions and writing events against another player’s character.

## Checks

- `node --test app/tests/*.test.mjs` — 130/130 passed.
- `supabase/tests/run-tests.ps1` — all SQL tests passed on migrations 0001–0020.
- Read-only GE-014 effective privilege audit against local Supabase — passed.
- Local Supabase reports migrations 0001–0020 applied.
- Node syntax checks and `git diff --check` — pending final pre-commit run.

## Next

Publish the GE-019.9 closeout and perform the planned final browser smoke check, then start GE-020 recovery repair and ordinary Mailpit-click verification.
