# GE-019.5 — extraction of all application route views

## Task and result

- **Task:** GE-019.5, progressively separate UI route views from the application entrypoint.
- **Repository / branch:** `rrrafchik/gurps-easy`, `development`.
- **Starting commit:** `018f1f23aaacdbf4de1b4303299ba5e29684d3b4`.
- **Implementation commit:** `e3bb9e71d71ff68f02d3bfcea5c06095fb863973`.
- **Publication:** pushed to `origin/development`; GitHub Actions run `50642999670` passed JavaScript and database jobs.

Extracted all UI route views from `app/src/main.mjs` into renderer factories with explicit dependencies. The entrypoint now keeps routing, dependency initialization, navigation, and startup orchestration. Existing route behavior and copy were preserved.

## Files changed

- New route modules: `app/src/campaign/campaign-home.mjs`, `campaign-create.mjs`, `campaign-detail.mjs`, `campaign-members.mjs`, `campaign-invitations.mjs`, `campaign-join.mjs`; `app/src/profile/profile-view.mjs`; `app/src/auth/auth-views.mjs`.
- Existing extracted modules: `app/src/character/character-editor.mjs`, `character-list.mjs`, `app/src/core/dom.mjs`.
- `app/src/main.mjs` — imports and wires the renderer factories; retains route dispatch/startup.
- Focused tests: `app/tests/campaign-home.test.mjs`, `campaign-create.test.mjs`, `campaign-detail.test.mjs`, `campaign-members.test.mjs`, `campaign-invitations.test.mjs`, `campaign-join.test.mjs`, `profile-view.test.mjs`, `auth-views.test.mjs`; plus prior DOM and character-view tests.
- `docs/architecture/GE-019-character-architecture.md`, `docs/DEVELOPMENT-DIARY.md`, `docs/project-status.md` — current progress and next dependency.
- `reports/latest-opencode-report.md` — this report.

## Checks

- `node --test app/tests/*.test.mjs` — 114/114 passed.
- PowerShell syntax check: `$files = Get-ChildItem app/src,app/tests -Recurse -Filter *.mjs; foreach ($file in $files) { node --check $file.FullName; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }` — passed.
- `git diff --check` — passed.
- GitHub Actions run `50642999670` for `e3bb9e71d71ff68f02d3bfcea5c06095fb863973` — JavaScript and database jobs succeeded.
- Chrome loaded the local application and the extracted campaign home displayed the existing saved campaign. No campaign or character data was changed.

## Commits and publication

- `b9dca55` campaign home.
- `a5f5d73` campaign creation.
- `94b2e28` profile.
- `ef8526b` campaign detail.
- `65bf612` campaign members.
- `66481d7` campaign invitations.
- `e3bb9e7` Auth and recovery views.
- [CI run 50642999670](https://github.com/rrrafchik/gurps-easy/actions/runs/50642999670).
- Push result: success to `origin/development`.

## Remaining work before GE-020

GE-019.5 is complete. GE-019.6–019.9 remain. GE-019.6 cannot safely add combat quick-access data yet: the current character schema is version 1, while the example `schema_version: 2` in §5.2 is expressly marked as illustrative and not an approved contract. No schema, API, or migration change was made. A precise compatible contract must be recorded before implementing references and synchronization.
GE-019.5 is complete. GE-019.6–019.9 remain before GE-020. The exact GE-019.6 proposal is now recorded in §5.3 of `docs/architecture/GE-019-character-architecture.md` and indexed in `docs/DEVELOPMENT-DIARY.md`: schema v2, explicit equipment kinds, quick-access ID references, atomic unlink-on-delete, and SQL privacy filtering of links to hidden sections. Its status is **proposed, awaiting explicit agreement**. No schema/API/migration code was changed. The application example in §5.2 remains illustrative until this contract is agreed.

## GE-020 preparation finding (read-only)

The central diary had incorrectly marked GE-020 complete although the detailed GE-020 journal says a normal click from Mailpit returns to the login route. Current `auth-views.mjs` requests `http://127.0.0.1:5173/#/reset-password`, while `supabase/config.toml` only allowlists the site root. The current Supabase docs say the recovery redirect target must match the configured redirect allowlist ([Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [Password-based Auth](https://supabase.com/docs/guides/auth/passwords)). The journals now agree that the ordinary-click scenario is unresolved. No Auth config or account was changed. Verify this hypothesis in the full GE-020 run after GE-019 prerequisites.
