# Latest OpenCode report — GE-026 operational readiness baseline

## Task

Prepare the next infrastructure-readiness block after GE-021–GE-025. The user asked to continue development while local pull is unavailable for about one hour. Work was limited to documentation and safe onboarding corrections; no production infrastructure or database was changed.

## Starting point

- Branch: development
- Starting HEAD: 8c3ce4ff5aac46d40e7785039d3ffa8691cb0104
- Local Supabase CLI stack was running on the user's machine.
- User-provided migration list confirmed Local and Local DB match through 0026.
- User opened the app at http://127.0.0.1:5173 and reported the first visual check looked normal. This is a preliminary smoke check, not full manual acceptance.

## Changes

1. Added docs/architecture/GE-026-operational-readiness.md:
   - actual local Node.js + Supabase workflow;
   - safe local preflight commands;
   - client config and secret-handling rules;
   - migration/update ordering;
   - explicit requirements for complete Supabase backup/restore;
   - staging deployment and restore-drill checklists;
   - distinction between confirmed local behavior and unverified production readiness.
2. Updated app/README.md:
   - replaced stale Python server command with npx --yes http-server app -p 5173;
   - updated the description to the current GE-021–GE-025 capabilities;
   - linked the unified manual acceptance and GE-026 docs.
3. Updated README.md:
   - removed the obsolete GE-015-only feature status;
   - documented current GE-021–GE-025 product capabilities and their acceptance status;
   - corrected local frontend startup to Node.js.
4. Updated docs/project-status.md:
   - added the GE-026 documentation baseline status;
   - explicitly left staging deployment and full backup/restore unverified.
5. Updated docs/DEVELOPMENT-DIARY.md:
   - registered GE-026 and recorded the actual work and boundaries.

## Changed files

- docs/architecture/GE-026-operational-readiness.md
- app/README.md
- README.md
- docs/project-status.md
- docs/DEVELOPMENT-DIARY.md
- reports/latest-opencode-report.md

## Commits

- b3b48ddeda2eed5c175d71c1e51e8bf2b36bcfa6 — add GE-026 operational baseline
- 9a0ffb0bb9a11a87ff40d8bdf0303bacaf8788db — update app README and Node startup
- 7304dabc8fa095b410213afd3ccf546d263ba6ae — refresh root README
- cbc0f77bafde33c3a5bb99bf4ebe240eeef44d87 — update project status
- 5c6af0031348bbc41505404fb1f04dc18189c39c — register GE-026 in diary

## Checks

- GitHub Actions status: checked after publication; final result is recorded in the completion message only after both jobs completed.
- User local checks (reported before this documentation block):
  - npx supabase status — local stack running; Edge Runtime stopped (not required for the currently checked scenarios).
  - npx supabase migration list — Local and Local DB matched for migrations 0001–0026.
  - npx --yes http-server app -p 5173 — server started.
  - User opened the app and reported the first visual check looked normal.
- Not run by this work: clean Linux deployment, production HTTPS/reverse proxy, SMTP configuration, full backup/restore, Storage object backup, load testing, monitoring, rollback drill.
- No local browser, Docker or Supabase commands were executed by the assistant.

## Security and data safety

- No production credentials were added to Git.
- No database reset, migration edit, destructive SQL, restore or production action was performed.
- No new runtime dependency was added.
- main was not modified.

## Remaining work

GE-026 is not fully complete. The documentation/preflight baseline is prepared. Next required evidence:
1. deploy a clean staging instance using the selected self-hosted Supabase topology;
2. verify HTTPS, reverse proxy, Auth redirects, SMTP and restart behavior;
3. create encrypted backups including database/global objects and external Storage files if Storage is enabled;
4. restore into a separate clean environment and verify representative user/campaign/character/session/roll/material/inventory and ACL data;
5. record actual RPO/RTO and operational gaps.

Do not claim production readiness until staging and restore drill pass.
