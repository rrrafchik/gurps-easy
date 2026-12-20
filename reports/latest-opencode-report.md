# GE-017.3 acceptance and GE-019 security/UI continuation

## Task and result

- **Task IDs:** GE-017.3 smoke-test acceptance; GE-019.3/GE-018 privacy closeout; first bounded GE-019.5 UI extraction.
- **Repository / branch:** `rrrafchik/gurps-easy`, `development`.
- **Starting commit:** `36dafa6eb236dd3c36d7ba83e8fdd7edbff6e6c0`.
- **Implementation commit:** `4fffda4731ac06cd6b8fab07d5f8855852f14ed2`.
- **Publication:** pushed to `origin/development`; working tree was clean before this report update.

The user accepted the GE-017.3 local browser smoke test as fully passed. GE-019.3 security checks were completed with the current local schema and PostgREST. The first small GE-019.5 refactor moved shared DOM helpers out of `main.mjs`; larger view extraction remains in progress.

## Changes

- `app/src/core/dom.mjs` — extracted `el`, `link`, `notice`, `errorText`, `field`, `selectField`, `button` and `card` without changing behavior or copy.
- `app/src/main.mjs` — imports the shared DOM helpers.
- `app/tests/dom.test.mjs` — four focused unit tests for elements, fields, notices and error messages.
- `supabase/tests/ge014_effective_privileges.sql` — added the current permission and character read RPCs to the explicit authenticated RPC allowlist.
- `docs/architecture/GE-017-rules-engine.md`, `docs/architecture/GE-019-character-architecture.md`, `docs/project-status.md`, `docs/DEVELOPMENT-DIARY.md` — recorded the user-confirmed smoke-test PASS, security closeout and GE-019.5 progress.

No product schema, migration, API contract or game rule changed. The security fix only updates the read-only audit allowlist; it does not change grants.

## GE-017.3 browser smoke test

The user confirmed the local GE-017.3 browser smoke test as fully passed. The observed test character was `5a7ab171-dd35-47dc-bb88-38f620f04d3f`; the UI showed carried items of 5 lb and 3 lb, a stowed 18 lb item excluded from carried load, and a carried item with no declared weight. Initial observed combat values were Basic Lift 20 lb, carried weight 8 lb, no encumbrance, Move 5 and Dodge 8. The user’s confirmation is recorded as the acceptance of the full smoke test, including save/reopen.

## GE-019.3 privacy checks

- `npx supabase migration list` showed local migrations 0001–0016 applied.
- `powershell -NoProfile -ExecutionPolicy Bypass -File supabase\tests\run-tests.ps1` rebuilt only the dedicated `gurps_easy_test` database, applied migrations 0001–0016, then passed the full SQL regression suite, including `08_character_read_privacy.sql`.
- The read-only audit `ge014_effective_privileges.sql` initially caught its stale allowlist. It now includes `public.has_campaign_permission(uuid,text)`, `public.list_campaign_characters(uuid)` and `public.get_character_sheet(uuid)`. Rerunning the audit directly against local Supabase passed all checks.
- Live PostgREST probe signed with the local JWT secret (secret not stored or printed): direct `GET /characters?select=data` as a stranger returned **403**; `POST /rpc/get_character_sheet` for the test character returned **200 / null**.
- Existing GE-019.3 report records the local POST/PATCH checks and owner/player/GM browser scenarios. SQL privacy tests cover hidden JSON fields, identity masking, full owner/GM access and stranger denial.

`npx supabase test db` was also tried against the user’s running Supabase stack. That CLI invocation is not the project’s supported test harness: it ran compatibility SQL without `supabase/tests/bootstrap.sql` and failed on the missing `tests` schema. The project’s dedicated database runner and the standalone read-only audit both passed; this unsupported invocation is not counted as a product regression.

## GE-019.5 first UI extraction

The shared DOM helpers were extracted as a small isolated step. The current Chrome tab contained unsaved local editor changes, so it was not reloaded during this refactor. The refactor was verified with unit tests and syntax checks, not a new browser run. Next step: extract `renderCharacterEditor` into a separate factory with explicit API, session and navigation dependencies, preserving current create/read/migrate/save/permission behavior.

## Checks

| Check | Result |
|---|---|
| `node --test app/tests/*.test.mjs` | PASS: 96/96 |
| `node --test app/tests/dom.test.mjs` | PASS: 4/4 |
| `node --check` over all `.mjs` under `app/src` and `app/tests` | PASS |
| Project SQL runner on dedicated `gurps_easy_test` | PASS: all migrations and SQL tests |
| Local Supabase read-only GE-014 effective privilege audit | PASS |
| Live stranger PostgREST probe | PASS: direct data select 403; protected RPC returned null |
| `git diff --check` | PASS |
| GitHub Actions run 50639166171 for `4fffda4` | PASS: `javascript` and `database` jobs |
| `npx supabase test db` against the running local Supabase | Unsupported harness attempt; failed before test setup because `bootstrap.sql` was not applied. See note above. |

Node emitted its existing `ExperimentalWarning` about localStorage; tests passed.

## Next step

Continue GE-019.5 by moving the character editor into its own module with an explicit dependency boundary. Keep the migration, permission and optimistic-save behavior intact; run unit/syntax checks and then a browser check when the local editor has no unsaved changes.

## Links

- [Implementation commit `4fffda4`](https://github.com/rrrafchik/gurps-easy/commit/4fffda4731ac06cd6b8fab07d5f8855852f14ed2)
- [GitHub Actions run 50639166171](https://github.com/rrrafchik/gurps-easy/actions/runs/50639166171)
- [GE-017 rules status](https://github.com/rrrafchik/gurps-easy/blob/development/docs/architecture/GE-017-rules-engine.md)
- [GE-019 task log](https://github.com/rrrafchik/gurps-easy/blob/development/docs/architecture/GE-019-character-architecture.md)
- [Project status](https://github.com/rrrafchik/gurps-easy/blob/development/docs/project-status.md)
- [Development diary](https://github.com/rrrafchik/gurps-easy/blob/development/docs/DEVELOPMENT-DIARY.md)
