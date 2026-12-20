# GE-017.3 acceptance and GE-019 security/UI continuation

## Task and result

- **Task IDs:** GE-017.3 smoke-test acceptance; GE-019.3/GE-018 privacy closeout; GE-019.5 gradual UI extraction.
- **Repository / branch:** `rrrafchik/gurps-easy`, `development`.
- **Starting commit:** `36dafa6eb236dd3c36d7ba83e8fdd7edbff6e6c0`.
- **Implementation commit:** `33b991c9d6a399b1d7d3c3c8f35d9403e35ad3d9`.
- **Publication:** pushed to `origin/development`; GitHub Actions run `50640127020` passed both JavaScript and database jobs.

The user accepted the GE-017.3 local browser smoke test as fully passed. The privacy regression checks and local privilege audit passed. GE-019.5 now has shared DOM helpers, the character editor, and the character list extracted from `main.mjs`; remaining route views are still queued.

## Changes

- `app/src/core/dom.mjs` — extracted shared element, link, notice, error, field, select, button, and card helpers.
- `app/src/character/character-editor.mjs` — moved the character editor renderer behind explicit injected dependencies.
- `app/src/character/character-list.mjs` — moved the character list renderer behind explicit injected dependencies.
- `app/src/main.mjs` — imports and initializes the extracted renderers; application behavior remains covered by existing tests.
- `app/tests/dom.test.mjs`, `app/tests/character-editor.test.mjs`, `app/tests/character-list.test.mjs` — tests helper behavior, editor permission gating, and masked player identity.
- `supabase/tests/ge014_effective_privileges.sql` — added the current permission and character-read RPCs to the explicit authenticated RPC allowlist.
- Updated GE-017, GE-019, project status, and development diary documentation.

## Verification

- `node --test app/tests/*.test.mjs` — 98/98 passed.
- `node --check` over all `.mjs` files under `app/src` and `app/tests` — passed.
- `git diff --check` — passed.
- `supabase/tests/run-tests.ps1` on isolated database `gurps_easy_test` — migrations 0001–0016 and SQL regression suite passed, including `08_character_read_privacy.sql`.
- Read-only GE-014 effective-privileges audit against local Supabase — all checks passed.
- Local PostgREST stranger probe: direct `GET /characters?select=data` returned 403; `get_character_sheet` returned HTTP 200 with `null` for the test character.
- Chrome loaded the modular editor for the saved local test character and displayed “Все изменения сохранены”. The GE-017.3 smoke test is recorded as fully PASS based on the user's confirmation.
- GitHub Actions run `50640127020` for `33b991c9d6a399b1d7d3c3c8f35d9403e35ad3d9` — JavaScript and database jobs succeeded.

The `npx supabase test db` attempt is not a valid runner for this repository's suite: it did not initialize the `tests` schema from the project's bootstrap script and failed before executing the suite. The supported `run-tests.ps1` runner passed the full SQL suite.

## GE-017.3 smoke-test record

The accepted local character is `5a7ab171-dd35-47dc-bb88-38f620f04d3f`. The browser scenario covered saving/reopening, carried mass, excluding stowed equipment, unknown carried weight, and the combat summary. The initially observed values included 8 lb carried against Basic Lift 20 lb, no encumbrance, Move 5, and Dodge 8. The user explicitly accepted the smoke test as fully passed on 2026-12-20.

## Next step

Continue GE-019.5 by extracting remaining route views from `app/src/main.mjs` in small, behavior-preserving steps. Keep dependencies explicit and add focused tests for each moved view.
