# GE-019.6 — schema v2 and character quick access

## Task and result

- **Repository / branch:** `rrrafchik/gurps-easy`, `development`.
- **Starting commit:** `60803bf485af52e7e3a5b4894b460ad3fc86afb5`.
- **Task:** implement the user-approved §5.3 contract for schema v2, equipment kinds, quick-access references, atomic unlink on confirmed deletion, and server-side privacy filtering.
- **Result:** implementation and local migration are complete; checks pass. Commit and CI publication are pending.

## Implementation

- New character data uses schema v2. Recognizable v1 data migrates in memory and becomes persistent only after explicit save; unknown fields are preserved and future/malformed versions are rejected.
- Equipment has one of five kinds. Existing records without a kind migrate as `item`.
- Combat quick access stores stable skill and weapon IDs. Weapon references only accept equipment of kind `weapon`; rename and stow/restore continue to resolve by ID.
- Confirmed deletion presents linked shortcuts and clears the entry and references in one version-checked save.
- Append-only migration `0017_character_schema_v2_references.sql` accepts v1 and v2, validates v2 links and kinds, filters combat when hidden, and strips links to hidden source sections for players. Owners and GMs retain full access.

## Checks

- `node --test app/tests/*.test.mjs` — 118/118 passed.
- `powershell -NoProfile -ExecutionPolicy Bypass -File supabase\tests\run-tests.ps1` — all SQL tests passed on migrations 0001–0017.
- `ge014_effective_privileges.sql` — read-only audit passed against local Supabase.
- Local Supabase migration list — 0001–0017 applied.
- `git diff --check` — pending final pre-commit run.

## Files

- `app/src/character-data.mjs`, `app/src/character/character-migrations.mjs`, `app/src/api/character-api.mjs`
- `app/src/character/character-editor.mjs`, new `app/src/character/character-links.mjs`
- JavaScript tests for API, v2 validation/migration, and reference cleanup
- New `supabase/migrations/0017_character_schema_v2_references.sql`
- SQL privacy and schema v2 tests; updated GE-014 audit allowlist
- GE-019 architecture and central development diary

## Next

After commit and CI, continue GE-019.7–019.9 before starting the full GE-020 recovery verification and fix.
