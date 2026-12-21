# Latest OpenCode report — GE-017 source review

## GE-020 closeout

GE-020 is complete. User confirmed saving the new password and a successful subsequent login after the normal Mailpit click and PKCE callback. Documentation was published in `development` commit `9f6029d`.

## GE-017 source review and test update

- Reviewed `app/src/rules/gurps4e-character.mjs`, its tests, and current GE-017 acceptance notes.
- The publisher’s *GURPS Update* pp. 2–3 corroborates attribute costs and the core secondary characteristic formulas. The official SJ Games character sheet shows Basic Lift and encumbrance rows. SJ Games’ 2026 Fourth Edition Revised announcement says rules and page references are unchanged, while wording and errata were updated.
- No mechanics change was justified by the available sources. Exact damage-table entries and Basic Lift rounding remain checked against the documented third-party-hosted primary-text scan; the available publisher-hosted previews do not show full Basic Set pp. 14–17. This remains a source limitation, not a confirmed rules defect.
- Added coverage for every high-ST table row from 40 through 100 and all intermediate ST values using the lower listed row, plus ST 101, 109, 110, 119 and 120. This includes the >100 per-10-ST rule.
- After locating publisher-hosted 4e *GURPS Lite* (Portuguese), coverage includes all damage rows ST 1–20 and every high-ST row/gap tested. Targeted GE-017 tests: 17/17 PASS. Full JavaScript suite: 132/132 PASS.
- CI run #221 (`50824340468`) for `a81b4b75947b57d6f6d708fe2c0c018ca47eca5b` passed both JavaScript and database jobs.

## Next

Continue GE-017’s source review while preserving the explicit distinction between publisher-corroborated rules and entries that are only checked against the secondary-hosted scan. Do not change mechanics without a confirmed source discrepancy. Full publisher-hosted Basic Set pp. 14–17 remain unavailable in the preview, so GE-017 remains partially complete.
