# Latest OpenCode report — GE-020 recovery

## Current result

GE-019.6–019.9 are complete on `development`. GE-020 is in progress. The normal click from the local Mailpit recovery email now successfully opens the new-password form after PKCE code exchange.

## GE-020 browser evidence (2026-12-20)

- Logged out of the test account without saving the in-memory legacy character draft.
- Requested recovery for `ge0173.test@example.com`; the app confirmed the request and a message appeared in local Mailpit.
- Clicked the email’s `Reset password` link normally. Supabase `/auth/v1/verify` redirected to `/#/reset-password`; the app exchanged the code and showed both new-password fields.
- Did not enter or change the password. User must finish the password change and confirm a successful subsequent login before GE-020 can close.
- No campaign or character data was changed.

## GE-019 evidence

- GE-019.6 commit `754408e23ed30aa91968d1b7e5ba3a4bc07aa2a5`; CI 50645383858 PASS.
- GE-019.7 commit `b003940eeccaf4d20cc6923238ca1584887f2b3c`; CI 50646197093 PASS.
- GE-019.8 commit `3cf4580692ccf4b7a039466063670c284619de6d`; CI 50646770404 PASS.
- GE-019.9 commit `2cd3e6316c1515936801438c9acaaa30f930c02a`; CI 50647015850 PASS.
- Local checks: 130/130 JavaScript tests, SQL regression suite through migrations 0001–0020, GE-014 read-only privileges audit, syntax checks, and `git diff --check` PASS.
- Local Supabase has migrations 0001–0020. Chrome legacy compatibility/quick-access smoke passed without saving the converted character.

## Next

User sets and confirms a new password in the currently open Chrome form, then verifies login. After that, update GE-020 status and proceed to the next planned work.
