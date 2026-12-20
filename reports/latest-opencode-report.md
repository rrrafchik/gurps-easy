# GE-019.5 — campaign join view extraction

## Result

- **Repository / branch:** `rrrafchik/gurps-easy`, `development`.
- **Commit:** `45efb81ad1ebc192d27b80611e611259a65ffd65` (`refactor: extract campaign join view`).
- **Published:** yes. GitHub Actions run `50640527892` completed successfully: JavaScript and database jobs passed.

Moved the campaign invitation redemption screen out of `app/src/main.mjs` into `app/src/campaign/campaign-join.mjs`. The renderer receives the page root, a router getter, and campaign API as explicit dependencies. Invitation RPC errors retain their prior user-facing messages.

## Files changed

- `app/src/campaign/campaign-join.mjs` — campaign join renderer and invitation error mapping.
- `app/src/main.mjs` — creates the renderer and routes `/join` to it.
- `app/tests/campaign-join.test.mjs` — covers successful redemption/navigation and invalid or expired invitation messaging.
- `docs/architecture/GE-019-character-architecture.md` — records the new extraction and verification.

## Checks

- `node --test app/tests/*.test.mjs` — 100/100 passed.
- `node --check` over all `.mjs` files under `app/src` and `app/tests` — passed.
- `git diff --check` — passed.
- GitHub Actions run `50640527892` — JavaScript and database jobs succeeded.

## Next step

Continue GE-019.5 by extracting another small route view from `app/src/main.mjs`, preserving behavior and adding focused tests.
