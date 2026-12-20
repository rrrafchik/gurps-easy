# GE-019.8 — game sessions and append-only event history

## Task and result

- **Repository / branch:** `rrrafchik/gurps-easy`, `development`.
- **Starting commit:** `b003940eeccaf4d20cc6923238ca1584887f2b3c` (GE-019.7 CI run 50646197093 passed).
- **Task:** add campaign session lifecycle and immutable events with historical snapshots.
- **Result:** implementation and local migration application are complete; checks pass. Commit and CI publication are pending.

## Implementation

- Added `game_sessions` with guarded transitions `planned → active → ended`; campaign managers create/start/end sessions.
- Added append-only `session_events` with extensible type, event data, optional character, actor, timestamp, and a stored snapshot independent of the current character equipment.
- Members may add events for their own character; managers may add events for any campaign character or a session-wide event. New gameplay events are rejected after session end.
- Event detail and snapshots are visible to the author and GM; other members receive event metadata only. Direct client table access is revoked.
- Cancellation adds one `event_cancelled` record referencing the original. It never deletes history or silently rolls back HP/FP; any correction is a separate action.

## Checks

- `node --test app/tests/*.test.mjs` — 130/130 passed.
- `supabase/tests/run-tests.ps1` — all SQL tests passed through migration 0020, including session authorization, append-only behavior, snapshot redaction, cancellation, lifecycle, and outsider denial.
- Read-only GE-014 effective privilege audit against local Supabase — passed.
- Local Supabase reports migrations 0001–0020 applied.
- Syntax checks and `git diff --check` — pending final pre-commit run.

## Files

- New `app/src/sessions/session-events.mjs` and `app/src/api/session-api.mjs`
- New tests `app/tests/session-events.test.mjs` and `app/tests/session-api.test.mjs`
- New `supabase/migrations/0020_game_sessions_events.sql` and `supabase/tests/11_game_sessions_events.sql`
- Updated RPC allowlists, GE-014 audit, architecture, development diary, and project status

## Next

GE-019.9 will exercise the full state/session/event sequence and legacy compatibility before GE-020.
