# Latest OpenCode report — Local GURPS reference corpus and GE-017 source cross-check

## Task

Organize the user-provided GURPS books for local reference, inspect the supplied Basic Set pages relevant to GE-017, and preserve source provenance in the project documentation.

## Work completed

- Copied all nine supplied files into `references/private-gurps/`. Added this directory to `.gitignore`; the books will remain local and are not included in Git commits or GitHub.
- Added `references/README.md` as a persistent catalog and handling note. Two provided `Weapons and Warriors` files have identical SHA-256 `979CEF411E5DFDC4799957D15CE78A0D4005CAD1718F44E896B1BB1991636412`; both copies were retained.
- Visually inspected the supplied Basic Set PDF cover/credits and printed pages 14–17. The source identifies Fourth Edition and shows volunteer translators/layout contributors in its credits. The relevant attribute costs, Basic Lift example/rounding, damage table through ST 100, and encumbrance text agree with the current implementation and the previously checked scan.
- Recorded this as a user-supplied Russian-language content cross-check, not an independently verified official publisher-hosted edition. The publisher-hosted Basic Set preview still does not expose full pages 14–17, so GE-017 source status remains partially corroborated. No game-rule implementation changed.
- Updated GE-017 source notes, project status, and development diary. No large book excerpts were added to tracked documentation.

## Changed tracked files

- `.gitignore` — excludes `references/private-gurps/`.
- `references/README.md` — local catalog and source handling note.
- `docs/architecture/GE-017-rules-engine.md` — records the new cross-check and its limitation.
- `docs/DEVELOPMENT-DIARY.md` — adds section 25.
- `docs/project-status.md` — updates GE-017 evidence and current CI.
- `reports/latest-opencode-report.md` — this report.

## Checks

- Confirmed all nine supplied files exist and were copied locally. `git status --ignored` showed `references/private-gurps/` ignored; the actual PDFs/DOCX are not staged.
- Used `pdfinfo` to confirm the Basic Set PDF has 580 pages. Rendered and visually inspected its cover/credits and the PDF pages corresponding to printed pages 14–17 with Poppler `pdftoppm`.
- Targeted test command: `node --test app/tests/gurps4e-character.test.mjs` — 17/17 passed.
- Full JavaScript test command: `node --test app/tests/*.test.mjs` — 132/132 passed.
- `git diff --check` passed for the preceding test/doc update; rerun before publishing this documentation update.

## Git and CI

- Starting commit: `64389f459443e5e947d321803883d3d4a9a78939`.
- Commit and push for this corpus documentation update: pending at report authoring time.
- Latest CI run at report authoring time: run #223 / `50829005769`, for `64389f459443e5e947d321803883d3d4a9a78939`; JavaScript and database jobs both succeeded. This CI does not contain or inspect the ignored local books.

## Limitations and next step

- The local corpus is available for future targeted checks; the complete books have not all been read. Consult the specific book and page needed by each active task, and record its edition and source status.
- The supplied Russian Basic Set PDF helps cross-check content but does not resolve the missing publisher-hosted full text or independently establish official translation provenance.
- Continue GE-017 source review without changing mechanics unless an authoritative source reveals a discrepancy.
