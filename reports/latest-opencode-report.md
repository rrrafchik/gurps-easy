# Latest OpenCode report — GE-017 source review

## GE-020 closeout

GE-020 is complete. User confirmed saving the new password and a successful subsequent login after the normal Mailpit click and PKCE callback. Documentation was published in `development` commit `9f6029d`.

## GE-017 source review and test update

- Reviewed `app/src/rules/gurps4e-character.mjs`, its tests, and current GE-017 acceptance notes.
- The publisher’s *GURPS Update* pp. 2–3 corroborates attribute costs and the core secondary characteristic formulas. The official SJ Games character sheet shows Basic Lift and encumbrance rows. SJ Games’ 2026 Fourth Edition Revised announcement says rules and page references are unchanged, while wording and errata were updated.
- No mechanics change was justified by the available sources. Exact damage-table entries and Basic Lift rounding remain checked against the documented third-party-hosted primary-text scan; the available publisher-hosted previews do not show full Basic Set pp. 14–17. This remains a source limitation, not a confirmed rules defect.
- Added boundary checks for damage table transitions at ST 40/41/44/45/46/49/50 and 99–120, including the above-100 per-10-ST rule.
- After locating publisher-hosted 4e *GURPS Lite* (Portuguese), expanded coverage to all damage rows ST 1–20 plus high-ST transitions and the >100 per-10-ST rule. Targeted GE-017 tests: 17/17 PASS. Full JavaScript suite: 132/132 PASS.
- Previous CI run #220 (`50823451951`) for `f59c685` passed both JavaScript and database jobs. The new ST 1–20 test and source-note updates still need their own CI run.

## Next

Publish the latest test/source update and verify its CI. Continue GE-017’s source review while preserving the explicit distinction between publisher-corroborated rules and entries that are only checked against the secondary-hosted scan. Do not change mechanics without a confirmed source discrepancy.
