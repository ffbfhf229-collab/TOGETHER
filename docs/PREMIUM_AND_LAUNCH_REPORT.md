# TOGETHER plans (FREE, PREMIUM, CLUB) and launch readiness

Date: 2026-12-17. Scope: subscriptions rebuilt as three plans, Stripe webhook
hardening, admin billing views, and a check of the free hosting setup.
Everything below was done and tested on this computer. **Nothing was deployed,
bought, upgraded or created in any Stripe, Render, Neon, Firebase or Cloudinary
account.**

## 0. Final answers (state on 2026-12-17)

| # | Question | Answer |
|---|---|---|
| 1 | Public application URL | **None yet.** The app has not been deployed, so there is no verified address. Render assigns `https://<service-name>.onrender.com` when the Blueprint is created; the exact name is only known after that |
| 2 | Stripe webhook URL | **None yet.** It will be `<that Render address>/api/stripe/webhook`. The route exists and is tested locally |
| 3 | Deployment provider | Render Free (web service, Frankfurt, `plan: free`) + Neon Free (PostgreSQL 18, reachable, 26 migrations applied, 0 users) + Firebase Authentication Spark + Cloudinary Free. All €0 |
| 4 | Stripe configuration | Product IDs connected: PREMIUM `prod_VpP9YJqJHnrvP9`, CLUB `prod_VpP9IYrhvi4Gli` (in `.env.local`, `render.yaml`, `render.production.example.yaml`). **Price IDs not retrieved**: no Stripe secret key is available on this computer, and none were invented. Paid checkout therefore stays off ("Not on sale yet") until a key and the Prices are set |
| 5 | Missing environment variables | See section 7b |
| 6 | Tests | All passed; see section 9 |
| 7 | Manual steps | See section 11 |

## 1. Summary

| Item | Status |
|---|---|
| FREE (€0, default for every member) | Working, with or without Stripe keys |
| TOGETHER PREMIUM (€2.99/month, yearly price configurable) | Product ID set. Not on sale until its Price IDs, the secret key and the webhook secret are set |
| TOGETHER CLUB (€9.99/month per club, yearly prepared) | Product ID set. Not on sale until its Price ID, the secret key and the webhook secret are set |
| Earlier plans PLUS and MASTER | Retired from sale. Existing members and payments kept and still honoured |
| Stripe webhook `POST /api/stripe/webhook` | Signature check, idempotency, failure log, all required event types: tested |
| Admin billing (overview, customers, payments, revenue, webhook log) | Admin-only, tested |
| Public deployment | **Not deployed and not verified.** No public app URL or webhook URL exists yet |

## 2. The three plans

All prices, names and benefits live in one file, `src/lib/plans.ts` (`PLANS`,
`entitlements()`, `PLAN_ORDER`). Stripe IDs live only in environment variables
(`src/server/env.ts`). Pages, checkout, settings, admin, legal terms and the
owner-admin app all read from these; no price is written anywhere else.

| | FREE | TOGETHER PREMIUM | TOGETHER CLUB |
|---|---|---|---|
| For | every member | one member | one verified club (bought by its owner) |
| Price | €0, forever | €2.99/month; yearly price set separately | €9.99/month; yearly when a yearly Price is set |
| Stripe | none | own Product, monthly and yearly Price | own Product, monthly (and later yearly) Price |
| Benefits | 2 posts/week, standard profile | unlimited posts, profile cover and extras, longer bio, more interests, more community channels, 5 % off promotions, 1 free promotion a month, Premium badge | the verified club is listed publicly; club management tools, events with registration, member management, club announcements in the feed |

PREMIUM and CLUB are separate subscriptions. Buying CLUB does not make the
owner Premium, and cancelling Premium does not touch a club's plan (both are
tested). The pricing page (`/premium`) shows the three plans side by side with
"for you" / "for your club" labels and a short "Premium or Club?" explanation.

**When paid checkout turns on.** A plan is on sale only when all of these hold:
`STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are set, the plan's Product ID
and at least one Price ID are set, and the server has read each Price from
Stripe and confirmed it is active, recurring with the right interval, priced
above zero and belongs to that Product. Otherwise the button reads "Not on sale
yet" and checkout returns 503 `billing_unavailable`. Yearly billing appears only
when a confirmed yearly Price exists; there is no silent fallback to monthly.

## 3. Removed (retired) plans and preserved data

- **Retired from sale:** PLUS and MASTER. They can no longer be bought or granted.
- **Kept:** all Stripe products, prices, customers, subscriptions and payment
  history. No subscription was cancelled and no Stripe object was deleted.
  Database values `plus` and `master` stay valid.
- **Legacy members keep their benefits** until their own subscription ends.
  Their badge shows as Premium and Settings labels the plan "(earlier plan)".
  Renewals keep working as long as `STRIPE_PRICE_PLUS` / `STRIPE_PRICE_MASTER`
  (and their `_ANNUAL` variants) stay set.
- **Moving to Premium:** a legacy member who chooses Premium is switched on the
  same Stripe subscription (Stripe prorates), not given a second one (tested).
- **Shop:** items that needed PLUS or MASTER now need "a paid member plan".
  Because all paid member plans rank equally, a legacy PLUS member can now also
  buy items that used to be MASTER-only. This is intentional and tested.
- **Not used:** `TOGETHER/STRIPE_IDS_FOR_CLAUDE.md` describes an older "Creator
  Premium" catalogue and itself says not to map those IDs without an explicit
  match. None of its IDs were used.
- **Manual migration (optional, owner decision):** to move legacy PLUS/MASTER
  subscribers to PREMIUM without waiting for them to switch, change each
  subscription's price in the Stripe Dashboard to the Premium Price. The webhook
  then updates the member automatically. Nothing was changed in Stripe here.

## 4. Subscription lifecycle

| Event | What happens |
|---|---|
| Checkout | Creates a Stripe Checkout Session for the chosen plan and interval. No plan is granted from the browser's success page |
| Activation | Only from a signature-checked webhook with Stripe status `active`, `trialing` or `past_due`. `incomplete` grants nothing |
| Upgrade monthly → yearly | Same subscription, charged now minus the unused month; if that payment fails Stripe keeps the monthly price |
| Yearly → monthly | Refused mid-year; the member turns off renewal and picks monthly when the year ends |
| Legacy → Premium | Same subscription, prorated |
| Cancel | Customer portal or Settings; access stays until the period ends |
| Renewal | `invoice.paid` records the payment and pays any configured Coins once per period |
| Payment failure | Payment recorded as failed, member notified once, audit entry; access kept while Stripe retries (`past_due`, 3-day grace) |
| Refund | Partial: amount recorded, plan kept. Full: payment marked refunded, Coins for that invoice taken back. A refund alone does not end a plan |
| Customer portal | `STRIPE_PORTAL_CONFIGURATION` optional; changes there arrive through the webhook |

## 5. Webhook

`src/app/api/stripe/webhook/route.ts` and `handleStripeEvent` in
`src/server/billing.ts`:

- Reads the raw body (Node runtime, not cached) and verifies the
  `Stripe-Signature` header with `STRIPE_WEBHOOK_SECRET`. Missing or bad
  signature → 400. Webhook secrets not set → 503.
- Idempotent: an event already in `stripe_events` is acknowledged as a
  duplicate. Subscription and invoice updates are serialized per object
  (advisory locks), so simultaneous duplicate deliveries notify once (tested).
- Handles `checkout.session.*`, `customer.subscription.*`, `invoice.paid`,
  `invoice.payment_succeeded`, `invoice.payment_failed`,
  `payment_intent.succeeded`, `payment_intent.payment_failed`,
  `charge.refunded`, `refund.created`, `refund.updated`. Other events are
  acknowledged and logged as "ignored".
- A plan is derived only from known Price IDs (or Prices of our own
  Products), never from metadata (tested with forged metadata).
- Failures go to `stripe_event_failures` (shown in Admin → Subscriptions) and
  return 500 so Stripe retries.

Database changes: `db/migrations/0030_premium_plan.sql` (plan constraints,
`payments.refunded_cents`, webhook log columns, `stripe_event_failures`,
shop plan mapping, `app.refresh_user_plan`).

## 6. Admin

Admin → Subscriptions (`/admin/subscriptions`, administrators only):
Stripe configuration per plan (on sale monthly/yearly, test or live mode; no
keys or IDs are shown), counts (Premium, Club, legacy, past due, cancelling,
granted), revenue (net of refunds, last 30 days and total, refunds, failed
payments, per plan), subscriptions with billing interval and customer status,
payment history with refunds, and the webhook log with unresolved failures.
Admins can grant Premium for a number of days; Club is bought only through
Stripe. Revenue figures are hidden from moderators.

### 6b. TOGETHER Admin (owner console): not deployed

The source of `together-admin/` (and its Windows launcher `dashboard-admin/`)
is in the repository, but **no TOGETHER Admin is deployed anywhere**.
`render.yaml` defines only the member app (`together`). Pushing to GitHub does
not deploy the admin.

How it is meant to run, separately from the member app:

1. **On the owner's PC (no hosting, no cost).** `npm run admin:build`, then
   `npm run admin:start` (port 3100), or the Windows app
   `dashboard-admin/dist/dashboard.exe`. The Windows app uses a private HTTPS
   origin inside the app; nothing is exposed to the internet. The `dist` folder
   on disk holds an old build from 15 Dec. Rebuild with
   `npm run admin:desktop:build` before using it. To manage the hosted site,
   `together-admin/.env.local` must point at the hosted database
   (`DATABASE_MODE=external` and `DATABASE_ADMIN_URL`). Migration
   `0024_owner_admin.sql` is already applied on Neon.
2. **A separate private web service (optional, later).** This would be its own
   Render service (or another host) that builds `together-admin`. It is not in
   `render.yaml` and has not been created. It needs these settings of its own:
   - an `https://` `ADMIN_URL`
   - `ADMIN_ALLOWED_IPS`
   - `TRUSTED_PROXY_HOPS=1`
   - its own session secret and encryption key
   - the owner's strong password and TOTP 2FA, set up before the first start

   A second always-on free Render service shares the free instance hours.

In both cases access is protected in the app itself, which was checked in the
source:

- Every page under `(console)` calls `requirePageSession()`: it needs an active
  database session, otherwise it redirects to `/login`.
- All 64 API handlers go through `ownerRoute`: IP allow list, same-origin check
  on writes, database session, CSRF on writes, rate limit, and owner check.
- Only `auth/login`, `auth/logout` and `auth/mfa` are public, and they keep the
  IP, origin and rate-limit checks.
- There is no sign-up. The member app's admin role gives no access to the owner
  console.

## 7. Deployment status

**Not deployed by this session, and no public deployment was verified.** There
is therefore no real app URL and no real webhook URL to report. The URLs in the
repository (`together-xyz.onrender.com`, `config-fixture.onrender.com`) are
examples and test fixtures, not live services.

What is prepared (see `DEPLOY_RENDER.md`):

- `render.yaml`: Render Free web service, Frankfurt, `plan: free`, health check
  `/api/health`, start script `scripts/render-start.mjs` (migrations,
  least-privilege DB role, Cloudinary and Firebase checks before serving).
- Neon Free PostgreSQL (TLS, no pooling), Firebase Authentication Spark,
  Cloudinary Free, as chosen earlier and documented there.
- Security headers in `next.config.ts`: CSP, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Permissions-Policy`, and HSTS when served over HTTPS.
- Payments are optional: with no `STRIPE_*` variables the deployed app runs on
  FREE only and costs €0 in Stripe.

Checked on this computer (measured):

- **Neon**: the connection in `.env.hosted-secrets.json` works (read-only
  check): PostgreSQL 18.7, `schema_migrations` has 26 entries up to
  `0025_firebase_cleanup.sql`, 0 users. Migrations 0026–0030 are applied
  automatically by `scripts/render-start.mjs` on the first deploy.
- **Production build**: `npm run build` exit 0.
- **Git**: `04_APP` is the public GitHub repo `ffbfhf229-collab/TOGETHER`
  (branch `main`, last pushed commit `03fc9fb`, 11 Dec). Render builds from
  that repo, but **none of this month's work is pushed**: 834 files are changed
  or new (61 MB, mostly brand images under `docs/brand`), including the whole
  `together-admin/` owner app. A scan of those files for Stripe, Neon,
  Cloudinary, Firebase and private-key patterns found nothing; `.env.local` and
  `.env.hosted-secrets.json` are git-ignored.
- **Accounts**: Render and Stripe dashboards are signed out in the app's
  browser; the GitHub CLI is not signed in. No Render CLI is installed.
- Not run: `render-start.mjs --check` against the real Cloudinary and Firebase,
  because its Cloudinary self-test uploads and deletes a file in the real
  account and the Firebase check needs the missing service-account key. It runs
  on every Render start anyway.

What is missing, and needs the owner (see section 11 for the exact clicks):
the push to GitHub, the Render Blueprint, the Firebase service-account key,
the Firebase authorized domain, and (to sell) the Stripe key, Prices and webhook.

### 7b. Missing environment variables

Hosted (Render), from `render.yaml` and `render-start.mjs --config-check`:

| Variable | State |
|---|---|
| `DATABASE_ADMIN_URL`, `DOCUMENT_ENCRYPTION_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Values exist in `04_APP/.env.hosted-secrets.json` (git-ignored); the owner pastes them into Render |
| `DB_APP_PASSWORD`, `SESSION_SECRET` | Render generates them (`generateValue`) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | **Missing.** The key file `together-6e20b-26f9cdd032a0.json` is not on this computer. Download a new one: Firebase console → Project settings → Service accounts → Generate new private key |
| `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL` | **Missing.** Legal notice (Impressum) data; only the owner can supply it |
| `APP_URL` | Not needed: taken from Render's `RENDER_EXTERNAL_URL` |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | **Missing** (only to sell) |
| `STRIPE_PRICE_PREMIUM_MONTHLY`, `STRIPE_PRICE_PREMIUM_YEARLY`, `STRIPE_PRICE_CLUB_MONTHLY` | **Missing** (only to sell); filled by `npm run stripe:setup` once the key is set |
| `STRIPE_ALLOW_LIVE=1` | Only if the two Products are **live-mode** Products (then a live key is needed and the start script refuses live keys without this flag) |
| `STRIPE_PRODUCT_PREMIUM`, `STRIPE_PRODUCT_CLUB` | Set |

## 8. Environment variables (payments)

| Variable | Needed for |
|---|---|
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | any paid plan |
| `STRIPE_PRODUCT_PREMIUM`, `STRIPE_PRICE_PREMIUM_MONTHLY` | Premium monthly |
| `STRIPE_PRICE_PREMIUM_YEARLY` | Premium yearly |
| `STRIPE_PRODUCT_CLUB`, `STRIPE_PRICE_CLUB_MONTHLY` | Club monthly |
| `STRIPE_PRICE_CLUB_YEARLY` | Club yearly (later) |
| `PREMIUM_PRICE_MONTHLY_CENTS`, `PREMIUM_PRICE_YEARLY_CENTS`, `CLUB_PRICE_MONTHLY_CENTS`, `CLUB_PRICE_YEARLY_CENTS` | optional display prices before Stripe is connected; once a Price is confirmed, Stripe's amount is shown |
| `STRIPE_PRICE_PLUS`, `STRIPE_PRICE_MASTER`, `…_ANNUAL`, `STRIPE_PRICE_CLUB_ANNUAL` | keep while legacy subscriptions exist |
| `STRIPE_PORTAL_CONFIGURATION` | optional customer-portal configuration |
| `STRIPE_ALLOW_LIVE=1` | required on purpose before live keys (`sk_live_…`) are accepted |

All are documented in `.env.example` and `render.production.example.yaml`.

## 9. Tests

Measured on this computer on 2026-12-17:

| Suite | Result |
|---|---|
| `npm run test:e2e` (run again after the Stripe ID changes) | 191 passed, 0 failed (before this work: 183) |
| `npm run test:ui` (desktop, mobile, app) | 81 passed, 1 skipped, 0 failed |
| `npm run test:storage` | 18 passed, 0 failed |
| `npm run test:coins` | 33 passed, 0 failed |
| `npm run test:stripe-setup` (new) | 8 passed, 0 failed |
| `together-admin`: `npm test` | 75 passed, 0 failed |
| `npm run typecheck`, `npm run lint` (app and owner-admin typecheck) | clean |
| `npm run build` | exit 0 |
| `ios-webkit` UI project | not run (can't run on this PC) |

`tests/stripe-setup.test.mjs` runs `scripts/stripe-setup.mjs` against the fake
Stripe: it connects both Products and their Prices without creating anything;
a missing Price is reported and left empty; `--create-missing` creates only
the missing monthly Prices (yearly only with an amount); a missing Product
fails and is never created; several candidate Prices are never guessed; swapped
Premium/Club IDs are flagged; a live key may read but changes need `--live`.

New or rewritten checks (in `tests/e2e.mjs`, `tests/support/e2e-shop.mjs`,
`tests/coins-db.test.mjs`, with a local fake Stripe in
`tests/support/fake-stripe.mjs`):

- a new member starts on FREE; checkout needs a verified e-mail and age 18+
- offers come from configuration: Premium monthly + yearly, Club monthly only
- Premium checkout creates a Checkout Session with the Premium price; nothing
  is granted before Stripe confirms; retired plans can't be bought
- Club checkout uses the Club price; yearly Club is refused without a yearly
  Price; only the club owner can buy; a second Club plan for the same club is refused
- Club webhook lists the club and does not make the owner Premium
- forged metadata and unknown Prices grant nothing; `incomplete` grants nothing
- Premium webhook → unlimited posts; bad signature → 400; duplicates and
  simultaneous duplicates handled once; `past_due` keeps access
- payment failure recorded and notified once; partial and full refunds
- monthly → yearly on the same subscription; yearly → monthly refused mid-year
- Premium promotion discount and free monthly promotion
- cancel → FREE, Club unaffected
- legacy PLUS/MASTER keep benefits and can move to Premium in place
- admin grants Premium only; overview, payments and webhook log are admin-only
  and contain no secrets
- shop plan items need a paid plan; Coins per paid period, refunds take them back

## 10. Changed files

Server: `src/lib/plans.ts`, `src/server/env.ts`, `src/server/billing.ts`,
`src/server/shop.ts`, `src/server/dashboard.ts`, `src/server/profiles.ts`.
API: `api/stripe/webhook`, `api/billing`, `api/billing/checkout`,
`api/admin/subscriptions`, `api/admin/stats`, `api/admin/users/[id]`,
`api/posts`, `api/posts/quota`, `api/uploads`, `api/profile/me`,
`api/communities/[slug]/channels`.
Pages and components: `(app)/premium/view.tsx`, `(app)/settings/view.tsx`,
`app/page.tsx`, `components/ui/core.tsx`, `components/nav.tsx`,
`u/[nickname]/view.tsx`, shop components, `lib/shop.ts`, admin pages
(overview, subscriptions, user detail), club manage and apply pages, profile
edit, create editor, post promote, assistant copy, legal terms.
Owner-admin (`together-admin`): shop and coins economy views, users filter,
services `coins.ts`, `shop.ts`, `users.ts`, `stripe.ts`.
Scripts and docs: `scripts/stripe-setup.mjs`, `scripts/render-start.mjs`,
`scripts/start.mjs`, `.env.example`, `render.yaml` (Stripe Product IDs),
`render.production.example.yaml`, `DEPLOY_RENDER.md`.
Migration: `db/migrations/0030_premium_plan.sql`.
Tests: listed in section 9, plus `tests/stripe-setup.test.mjs` and the `test:stripe-setup` script in `package.json`.

Backups: database `_backup/db-2026-12-17T18-59-25`; config files
`_backup/premium-launch-2026-12-17/`. Not backed up before editing:
`scripts/start.mjs`.

## 11. Manual steps for the owner

Free launch (FREE plan only, €0):

1. **Push the code.** Approve a commit and push of `04_APP` to
   `github.com/ffbfhf229-collab/TOGETHER` (public). Decide first whether
   `together-admin/` (the owner-admin app) and `docs/brand` images belong in a
   public repo. Claude can do the commit and push once you say so; if the push
   asks for a GitHub sign-in, complete it in the window that opens.
2. **Firebase key.** Firebase console → project `together-6e20b` → Project
   settings → Service accounts → Generate new private key. Keep the downloaded
   JSON private.
3. **Render.** Sign in at dashboard.render.com (free account, no card) → New →
   Blueprint → connect the GitHub repo (or paste its public URL) → Render reads
   `render.yaml` and asks for every `sync: false` value. Paste them from
   `04_APP/.env.hosted-secrets.json` (section 7b), the whole Firebase JSON as
   `FIREBASE_SERVICE_ACCOUNT_JSON`, and your legal-notice data as
   `OPERATOR_NAME/ADDRESS/EMAIL`. Leave the Stripe secrets empty for now.
   Check that the plan shows **Free** before you click Apply.
4. **Wait for the first deploy.** The log must show the migrations
   (0026–0030), "App connects as together_app", the Cloudinary and Firebase
   checks, and "Starting the web server". Render shows the address
   `https://<name>.onrender.com` (HTTPS is automatic).
5. **Firebase authorized domain.** Firebase console → Authentication →
   Settings → Authorized domains → add `<name>.onrender.com`.
6. **Verify.** Open `https://<name>.onrender.com/api/health`, register a
   new account, confirm the e-mail, sign out and sign in again. Then run the
   acceptance list in `DEPLOY_RENDER.md`. Only after this is the URL verified.

Selling Premium and Club (optional, later):

7. Sign in to the Stripe account that owns `prod_VpP9YJqJHnrvP9` and
   `prod_VpP9IYrhvi4Gli`; note whether they are test or live. Copy that mode's
   secret key into `04_APP/.env.local` as `STRIPE_SECRET_KEY`.
8. Run `npm run stripe:setup`. It reads the Prices and writes their IDs. If a
   Price is missing (for example the yearly Premium one), decide the amount and
   run `npm run stripe:setup -- --create-missing --premium-yearly=<cents>`
   (add `--live` for live mode).
9. In PowerShell in `04_APP`: `$env:APP_URL="https://<name>.onrender.com"`, then
   `npm run stripe:setup -- --webhook` (add `--live` for live mode). It
   creates the endpoint `https://<name>.onrender.com/api/stripe/webhook` with
   every needed event and saves its signing secret into `.env.local` as
   `STRIPE_WEBHOOK_SECRET` (it is not printed).
10. In Render → Environment add `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
    `STRIPE_PRICE_PREMIUM_MONTHLY`, `STRIPE_PRICE_PREMIUM_YEARLY`,
    `STRIPE_PRICE_CLUB_MONTHLY` (and `STRIPE_ALLOW_LIVE=1` for live keys),
    then redeploy. Admin → Subscriptions must show both plans "on sale".
11. Optional: move legacy PLUS/MASTER subscribers to Premium in the Stripe
    Dashboard.

## 12. Not finished

- No public deployment, so no verified HTTPS app URL or webhook URL.
- Stripe Product IDs are set, but their Price IDs were not read (no secret
  key here). Whether the Products are test or live mode is not known. Paid
  checkout is off by design until then.
- The yearly Premium price is not decided (tests use a test-only amount).
- Real payments with a Stripe test card in Stripe's hosted Checkout were not
  run: that needs the owner's Stripe test account. The local tests use a fake
  Stripe API and locally signed webhooks.
- The `ios-webkit` UI test project can't run on this PC.
- `render-start.mjs` full checks against the real Cloudinary and Firebase were
  not run here (see section 7); Neon was checked read-only.
