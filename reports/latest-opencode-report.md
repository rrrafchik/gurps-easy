# GE-019.5 — campaign home view extraction

## Task and result

- **Task:** GE-019.5, extract the campaign home route as a small UI module.
- **Repository / branch:** `rrrafchik/gurps-easy`, `development`.
- **Starting commit:** `15383e075fc811d86da8568bbd9b473e4cf571d1`.
- **Implementation commit:** `b9dca55c1c89b8cf0168ed421c794303813bfe9e`.
- **Publication:** pushed to `origin/development`; GitHub Actions run `50641002534` passed JavaScript and database jobs.

Moved the campaign list screen from `app/src/main.mjs` into `app/src/campaign/campaign-home.mjs`. The renderer receives only the root element and campaign API. Existing links, copy, loading state, empty state, status labels and error behavior were preserved.

## Files changed

- `app/src/campaign/campaign-home.mjs` — campaign home renderer.
- `app/src/main.mjs` — initializes and routes to the extracted renderer.
- `app/tests/campaign-home.test.mjs` — campaign card, empty list, and API error cases.
- `docs/architecture/GE-019-character-architecture.md` — GE-019.5 progress and verification.
- `docs/DEVELOPMENT-DIARY.md` — completion note and next step.
- `reports/latest-opencode-report.md` — this report.

## Checks

- `node --test app/tests/*.test.mjs` — 103/103 passed.
- PowerShell syntax check command: `$files = Get-ChildItem app/src,app/tests -Recurse -Filter *.mjs; foreach ($file in $files) { node --check $file.FullName; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }` — passed.
- `git diff --check` — passed.
- GitHub Actions run `50641002534` — JavaScript and database jobs succeeded; database migrations and SQL regression suite passed.
- Browser manual check — not run; this extraction is covered by focused renderer tests and CI.

## Publication and references

- Implementation commit: [b9dca55](https://github.com/rrrafchik/gurps-easy/commit/b9dca55c1c89b8cf0168ed421c794303813bfe9e).
- CI run: [50641002534](https://github.com/rrrafchik/gurps-easy/actions/runs/50641002534).
- Changed implementation files: [campaign-home.mjs](https://github.com/rrrafchik/gurps-easy/blob/development/app/src/campaign/campaign-home.mjs), [main.mjs](https://github.com/rrrafchik/gurps-easy/blob/development/app/src/main.mjs), [campaign-home.test.mjs](https://github.com/rrrafchik/gurps-easy/blob/development/app/tests/campaign-home.test.mjs).
- Push result: success to `origin/development`.

## Next step

Continue GE-019.5 by extracting another small route view from `app/src/main.mjs`, preserving behavior and testing its main states.
