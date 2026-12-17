# TOGETHER platform transformation: results (15 Dec 2026)

This is a record of what was changed and measured on this machine. Nothing here is deployed: there is no public address yet, and none is assumed anywhere in the code or the builds.

## 1. What was inspected
- The member app (`src/`): pages, API routes, server modules, billing and webhook handling, consent, moderation, storage and the shell.
- The owner console (`together-admin/`): its routes, services, role checks, audit log and rate limits.
- Both desktop hosts: `desktop/` (member) and `dashboard-admin/` (owner console).
- Migrations `0001`–`0025`, the test suites, the deploy files (`render.yaml`, `DEPLOYMENT.md`, `DEPLOY_RENDER.md`) and the Stripe scripts.
- `_backup/ecosystem-20261214`, used to tell earlier behaviour apart from behaviour introduced during this work.

## 2. What was changed
- **Design system and redesign.** One set of tokens for light and dark (`src/app/globals.css`), documented in `docs/DESIGN_SYSTEM.md`. Fewer nested frames and borders. Motion and glass effects follow the system's reduced-motion setting.
- **Brand.** The ring icon is now the vector master in `src/lib/brand-mark.mjs`. The owner console uses an ink-tile variant from `src/lib/admin-mark.mjs`. `scripts/gen-icons.mjs` generates the favicon, PWA, Apple, Windows and installer icons, and `scripts/validate-brand.mjs` checks them. See `docs/brand/together-ring/README.md`.
- **Shop, Coins, Quests and profile customization.** Migration `0026`, member API under `src/app/api/shop/`, and the pages `/shop` and `/profile/customize`.
- **Feedback Center.** Migration `0026`, `src/app/api/feedback/` and `/feedback`, which has its own main-menu entry.
- **Owner console.** Coins, Shop, Quests and Feedback screens and APIs in `together-admin/`, with an inbox entry for new feedback.
- **Subscription Coin rewards.** Paid from the verified Stripe webhook in `src/server/billing.ts`.
- **Desktop.** Both Windows apps were built. The owner console's packaged server now starts; see Bugs fixed.
- **Docs.** `README.md`, `DEPLOYMENT.md`, `docs/DEVELOPMENT.md`, `docs/DESIGN_SYSTEM.md` and `dashboard-admin/README.md` (adds "If the console does not start").

## 3. Features
- **Shop** has four tabs: Featured, Cosmetics, Coins and Quests. Quests live inside the Shop.
  - Cosmetics are bought with Coins and can be previewed, applied and removed on `/profile/customize`.
  - There is no inventory section and no achievements system. The UI test `tests/ui/economy.spec.mjs` checks that neither word appears on any Shop tab.
- **Coins** are a server-side ledger:
  - `coin_wallets`, plus `coin_transactions` with a unique idempotency key and a trigger that rejects updates and deletes.
  - Balances change only through the database functions `coin_post`, `shop_purchase`, `cosmetic_apply` and `quest_claim`.
- **Quests** come in five kinds: Daily, Weekly, Special, Community and Limited-time. They are claimed once per period, server-side. Free members earn Coins this way.
- **Plan rewards (PLUS, MASTER, CLUB).**
  - The amounts are set by the owner in the console. They are off until set; no amounts were invented.
  - Coins are granted once per paid invoice, after the signed Stripe webhook (`grant_subscription_coins`).
  - Members keep earned Coins when they cancel. Only a full refund takes back the Coins that came with that payment (`reverse_subscription_coins`).
- **Feedback Center.**
  - Types: bug, feature, UI/UX, general, other.
  - Statuses: Received, Under Review, Planned, In Progress, Completed, Declined.
  - Members see their own history.
  - The owner can filter, change status, reply, hide or restore an entry, and see the event history.
  - Submissions earn nothing automatically. Screenshots are checked and re-encoded on the server.
- **Subscriptions.** FREE €0, PLUS €2.99, MASTER €7.99, CLUB €9.99. The existing Stripe configuration and Price IDs were kept unchanged.

## 4. Bugs fixed
- **The packaged owner console could not start its server** (`Cannot find module 'next/dist/compiled/webpack/webpack-lib'`).
  - Cause: Electron only resolves modules inside the app's resources, and Next's standalone output leaves webpack out.
  - Fix: `dashboard-admin/server.cjs` now passes the build-time config the same way Next's own standalone server does. Reproduced outside the project, then fixed and rebuilt.
- **Optional diagnostics for the packaged console** (`dashboard-admin/main.cjs`). Set `DASHBOARD_DIAGNOSTICS=1` to get `server-diagnostics.log`. Nothing is written without it.
- **The owner console's desktop test**:
  - It read a stale `runtime.json` from an earlier run. Profiles are now reset first.
  - It started the packaged app hidden, so the normal window close had nothing to close.
  - It filled a field inside a collapsed section without opening it.
- **The member desktop test** expected a straight apostrophe and a baked server address. It now accepts the `--configure` build (no address, plus a connection screen on first start).
- **The public Shop asset route** served draft items. It now serves published items only.
- **Regressions introduced during this work and then fixed:**
  - The default theme had changed to "system". It is restored to "dark".
  - A lint error in the console's feedback screen.
  - An outdated colour in a Shop validation message.

## 5. Security
- Every economy and feedback route in the owner console goes through `ownerRoute`: a server-side session and role check plus a rate limit. Balance changes, reward changes and refunds are written to the audit log. No admin secret reaches the browser.
- The coin ledger is append-only, enforced by a database trigger. Writes go through idempotent database functions inside transactions. Row-level security lets members read only their own wallet and transactions.
- Subscription Coins are granted only from the Stripe webhook after signature verification, never from the browser.
- The packaged owner console keeps its Electron hardening: run-as-node is off, the app loads only from the asar archive with integrity validation, `NODE_OPTIONS` and the inspector are disabled, and cookie encryption is on.
- No secrets, `.env.local` values or e-mail addresses were written into code, logs or docs.

## 6. Database changes and migrations
- `db/migrations/0026_shop_coins_quests_feedback.sql` adds:
  - wallets, the ledger and its guard trigger, reward rules and subscription rewards;
  - shop assets, collections, items and purchases, plus profile cosmetics;
  - quests and quest claims;
  - feedback submissions, screenshots and events;
  - the functions named above and RLS policies.
- `npm run db:audit` passed (87 tables).

## 7–9. Tests run, passed, failed
All runs were on this machine against the embedded database. A number means the suite printed that count.

| Check | Command | Result |
|---|---|---|
| Types, member app | `npm run typecheck` | pass |
| Types, owner console | `npm run admin:typecheck` | pass |
| Lint, member app and console | `npm run lint` | pass, no warnings |
| Brand assets | `node scripts/validate-brand.mjs` | pass |
| Database audit | `npm run db:audit` | pass, 87 tables |
| Storage | `npm run test:storage` | 18 passed, 0 failed |
| Safety detection | `npm run test:safety` | 69 + 61 passed, 0 failed |
| Coins (database) | `npm run test:coins` | 33 passed, 0 failed |
| Member API end-to-end | `npm run test:e2e` | 177 passed, 0 failed |
| Owner console API | `npm run test:admin` | 73 passed, 0 failed |
| Owner console UI | `npm run test:admin-ui` | 11 passed |
| Browser UI: desktop, mobile and Electron projects | `npx playwright test --project=desktop --project=mobile --project=app` | 67 passed, 1 skipped, 0 failed |
| Browser UI: iOS WebKit project | `npx playwright test --project=ios-webkit` | **incomplete**: 5 passed (`/home`, `/discover`, `/friends`, `/activities`, `/clubs`), then Avast removed WebKit's executables mid-run, so 4 failed to launch and 15 did not run |
| Production builds | `npm run build`, `npm run admin:build` | both compile |
| Member desktop | `npm run test:desktop` | 3 passed: window, menu and links, the retry page, the packaged build's fuses and connection |
| Owner console desktop | `npm run test:admin-desktop` | 13 checks passed, run against the rebuilt package |

Notes on these results:
- **Skipped test.** `redesign.spec.mjs` runs only with `REDESIGN_QA=1` against its own database.
- **Run order.** `test:e2e` ran before the final small edits: the dark theme default, test files and two console strings. None of them touches the member API.
- **Three older UI tests were updated** to follow intentional design changes. On wide screens, a page with a lead section keeps its title screen-reader-only. The onboarding error appears once per breakpoint. The Discover search button is now "Search TOGETHER". The tests now check what is visible.
- **New tests.**
  - `tests/ui/economy.spec.mjs` covers the Shop tabs, no inventory or achievements, and the Feedback flow.
  - Shop, Feedback and Customize were added to the page checks in `tests/ui/pages.spec.mjs`.
  - `together-admin/tests/economy.mjs` covers the owner economy.
  - `tests/coins-db.test.mjs` covers the coin functions.

## 10. Remaining issues
- **Not deployed.** There is no public backend address. The member desktop app was built with `--configure`, so it asks for the server address on first start. Rebuild it with the real https address once one exists.
- **Not code-signed.** Both exes and installers are unsigned, so Windows SmartScreen will warn on install.
- **iOS/WebKit browser tests are incomplete.** Playwright's WebKit was installed, but Avast blocks `Playwright.exe`, `WebKitWebProcess.exe` and `WebKitGPUProcess.exe` (they appear in Avast's reputation log), and a reinstall fails with EPERM. Only the 5 page checks that ran before the block are measured. Finishing the run needs an Avast exception for the `ms-playwright` folder, which is the machine owner's decision. Playwright's WebKit on Windows is not Safari on an iPhone, so a check on a real device is still worthwhile.
- **Parental consent.** The existing guardian e-mail consent flow for under-14 sign-ups was kept. It is not verified parental consent in a legal sense and needs legal review for each target country.
- **Plan Coin rewards stay at zero** until the owner sets amounts in the console.

## 11. External credentials needed for production
Each of these goes into the host's environment settings, never into the repository:
- Stripe live secret key and webhook signing secret. The existing Price IDs are already configured.
- A hosted PostgreSQL `DATABASE_URL`.
- S3-compatible storage credentials.
- SMTP or mail credentials.
- The public https `APP_URL`.
- A Windows code-signing certificate, if signed installers are wanted.

## 12. Production readiness
The code, migrations, tests and builds are ready to deploy to a host that has the credentials above. That has not been done, and nothing here claims it has.

## 13–14. Desktop apps
Both apps were rebuilt on this machine on 15 Dec 2026 at 18:13 and 18:14 from the final source. Their desktop tests passed against those builds. None of the files is signed.

| File | Size (bytes) | SHA-256 (first 16) |
|---|---|---|
| `04_APP/desktop/dist/TOGETHER-Setup.exe` | 121,786,963 | ee207f09e0438031 |
| `04_APP/desktop/dist/win-unpacked/TOGETHER.exe` | 250,777,088 | — |
| `04_APP/dashboard-admin/dist/TOGETHER-ADMIN-Setup.exe` | 127,485,758 | 537acfaeb3b1cdd5 |
| `04_APP/dashboard-admin/dist/win-unpacked/TOGETHER-ADMIN.exe` | 250,777,088 | — |
