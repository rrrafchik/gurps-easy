# Latest development report — GE-024.4, GE-027 and GE-026 handoff

## Scope

User approved two fixes: (1) consolidate NPC editor into one short NPC card plus one JSON import/stat block supporting GURPS Easy and external JSON; (2) add CP progression, with GM awards, owner spending and campaign-configurable self/approval/disabled policy. User also asked to proceed to the next item in the development diary.

## NPC card — GE-024.4

- Replaced fragmented NPC JSON fields with one public-facing NPC card and one stat-block import field.
- Supports `.json` file upload or pasted JSON, 32 KB limit, malformed/non-object rejection, native GURPS Easy and common external wrapper recognition. Unknown source fields remain preserved in the GM-only stat block.
- GM sees a collapsible JSON stat block; player-visible projection excludes stat_block and GM notes.
- Append-only migration 0027 consolidates legacy stats/skills/advantages/disadvantages/abilities/equipment/secrets into stat_block and tightens player visibility allowlist.
- JavaScript and database CI passed for the NPC slice (run 51652326115, commit c803376052a142cee51651eaa5d9993d92bf0d95).
- Manual Chrome role acceptance after local migration 0027 remains pending.

## Character progression — GE-027 (partial)

- Added `secondary_adjustments` to normalized character data, validation and derived calculations.
- Added append-only migration 0028 with campaign advancement policies, CP ledger and secure RPCs for account balance, GM awards, policy read/update and atomic +HP/+FP purchases.
- UI shows earned/spent/available CP; GM can award CP; character owner can buy +1 maximum HP (2 CP) or +1 maximum FP (3 CP).
- HP/FP purchases are performed in one SQL transaction with balance validation and character update; current HP/FP remain separate in character_states.
- GM campaign policy can set categories to self, approval or disabled. HP/FP purchase RPC explicitly blocks non-self policy. Default policy: self for basic/secondary stats, approval for skills/advantages/disadvantages/abilities.
- Security hardening allowlist contains only implemented authenticated business RPCs. Draft generic request/review functions/tables are not granted to authenticated until each purchase can be atomically applied to a structured trait; UI does not expose a false-positive request flow.
- Added SQL regression for GM award, account balance, HP cost, insufficient funds, player award denial, stranger privacy, and campaign approval blocking self-purchase.
- JavaScript and database jobs passed in CI run 51652431706 on commit 48a4340ab0214d8cb1b4574f0369c48ee1ef77ce.
- GE-027 is NOT complete: request queue and real purchases for attributes/skills/advantages/disadvantages/abilities require further implementation, GURPS source-backed cost/prerequisite catalog, concurrency tests and UI. Current base attribute editing still needs integration with CP accounting before full advancement acceptance.
- Manual browser acceptance for CP/HP/FP not run.

## Next diary stage — GE-026 operational readiness

- GE-026 documentation baseline exists and local Node/Supabase instructions are current.
- Actual staging deployment, reverse proxy/HTTPS, SMTP configuration and full backup/restore drill cannot be executed from this repository-only session. They require a separate staging host/environment and operator-provided access/configuration.
- No production server was changed; no database reset or destructive operation performed.
- Next actionable external dependency: user provides/chooses a staging server or local clean test host, deployment topology and a safe backup destination. Restore must be tested in a separate clean environment, never over the user's working database.

## Branch and checks

- All work was committed to `development`; `main` untouched.
- Latest code-validation commit: `48a4340ab0214d8cb1b4574f0369c48ee1ef77ce` (CI run 51652431706: JavaScript PASS, Database PASS).
- Subsequent commits update documentation and diary; their CI is checked separately before reporting final completion.
- Local Chrome, Docker and Supabase were not run by the assistant. The user must pull and apply migrations 0027–0028 locally before browser acceptance.

## Required user-side verification after pull

1. `git pull --ff-only origin development`
2. `npx supabase migration list` — Local and Local DB should match through 0028.
3. `npx supabase migration up` — apply pending append-only migrations; do not reset.
4. Start `npx --yes http-server app -p 5173`.
5. Test NPC JSON import as Owner/GM, confirm player sees only published short fields and never the stat block.
6. Test GM CP award, player balance, +HP/+FP purchases, insufficient balance, reload persistence, and campaign policy `approval` blocking direct purchase.

Do not mark GE-024.4 or GE-027 manually accepted until these browser checks are reported.


## Corrective UI slice — NPC sheet and character advancement

- Branch: fix/npc-sheet-and-character-advancement.
- NPC materials now render as file-like icon cards. Opening a card displays a sheet with sections for overview, attributes, skills, advantages, disadvantages, abilities, equipment, secrets and unknown data.
- GM can edit/save the source stat block in the sheet's JSON section. Arbitrary external formats are preserved and grouped where recognized; semantic conversion into native GURPS fields is not claimed.
- Secrets are again a separate GM-only NPC field. Append-only migration 0029 extracts legacy secrets from stat_block and keeps secrets outside the player-visible allowlist.
- The ordinary character editor now has a dedicated Development tab. CP balance, GM awards and owner purchases (+1 max HP for 2 CP, +1 max FP for 3 CP) are placed there. Current HP/FP remain separate.
- JavaScript syntax/unit tests and database migration/regression CI are pending PR run. No local browser test was performed. Do not mark the slice manually accepted until Owner/GM/Player browser checks pass.
