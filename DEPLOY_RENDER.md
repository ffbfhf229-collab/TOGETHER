# Deploy TOGETHER with a strict €0 budget

Status, 11 December 2026: source is public at
[ffbfhf229-collab/TOGETHER](https://github.com/ffbfhf229-collab/TOGETHER).
**No public backend has been deployed or verified. No production release is published.**
See the [current launch report](TOGETHER_ZERO_COST_LAUNCH_REPORT.md).

## Selected services

| Purpose | Selected plan | Behavior |
|---|---|---|
| HTTPS pages and API | Render Free Node web service in Frankfurt | Temporary disk, idle sleep, cold starts and finite monthly quotas. |
| Persistent data | Neon Free PostgreSQL 18 in Frankfurt | Direct TLS connection, scale-to-zero and finite compute/storage/transfer quotas. |
| Registration, login and account emails | Firebase Authentication Spark | Email/password, built-in verification and reset messages. No client Firebase SDK or frontend key. |
| Profile/post media and private documents | Cloudinary Free | Authenticated raw assets; server-authorized media responses. Finite monthly credits and storage/transfer quotas. |
| Source/builds/downloads | GitHub Free public repository | Standard public runners; releases gated on verified backend acceptance. |

Use Free/Spark only, without cards, billing activation, trials or paid upgrades.
The deployment uses no separate SMTP provider. Published plan details:
[Render](https://render.com/docs/free), [Neon](https://neon.com/pricing),
[Firebase Authentication limits](https://firebase.google.com/docs/auth/limits),
[Cloudinary](https://cloudinary.com/pricing).
Free allowances do not provide unlimited capacity or guaranteed availability.
Do not add keep-alive pings to prevent provider sleep. Background jobs stop while
the web service sleeps. PostgreSQL LISTEN connections can consume active compute.

## Provider configuration

The Neon project is `ancient-mud-68128815`, production branch
`br-old-shadow-bhej5t2w`, database `neondb`. Connection pooling must stay off:
realtime updates use PostgreSQL LISTEN/NOTIFY. Keep `sslmode=require`; the app
upgrades remote connections to certificate-verified TLS. The startup migrator
creates `together_app` with no superuser or RLS bypass. The public application
cannot access the separate owner-admin schema.

Production uses Firebase project `together-a1e32` (display name "Together",
project number 684434017378). Set `FIREBASE_PROJECT_ID=together-a1e32`; the
service-account JSON must have the same `project_id`, or startup stops.
In that project: Authentication → Get started → Sign-in method → enable
Email/Password, and register one Web app (Project settings → Your apps) to obtain
the REST API key. Generate the service-account key under Project settings →
Service accounts. Never commit or display its JSON. The older project
`together-6e20b` is no longer used for production.
The registered web app provides a REST API key used only by the backend.
After Render assigns a real HTTPS hostname, add that exact hostname to Firebase
Authentication's authorized domains. The server sends exact-origin continue
URLs. Built-in Firebase email action pages handle verification/reset; users can
then return to TOGETHER. Test actual receipt and completion before launch.

Cloudinary credentials stay on the server. The adapter uploads authenticated raw
assets, never unsigned public media. `/api/media/[id]` applies the app's existing
visibility and conversation permissions before proxying bytes. Image decoding,
re-encoding, metadata removal and format checks remain active. Cloudinary uploads
are capped at 10 MiB after processing. Private verification documents remain
encrypted with the existing document key. Provider signed delivery URLs and
credentials are never returned to clients.

A fresh cloud database starts empty. No local members or files are copied by
provisioning. Existing local accounts are not automatically linked by email.
Any migration of real accounts requires a backed-up procedure that proves
identity ownership and preserves private media and document encryption keys.

## Render Free creation

Verify the repository is **ffbfhf229-collab/TOGETHER**, branch `main`, root blank.
Select **Free $0/month** explicitly, region Frankfurt, and no paid disk/database.

- Build: `npm ci --no-audit --no-fund && npm run build`
- Start: `node --max-old-space-size=384 scripts/render-start.mjs`
- Health path: `/api/health`

Use protected Render environment fields for these values. They are server-only,
except the optional public STUN URL. Do not copy secrets into GitHub variables,
public reports, screenshots, build arguments or browser code.

| Variable | Value/source |
|---|---|
| `NODE_VERSION`, `PORT` | `24`, `10000` |
| `DATABASE_MODE` | `external` |
| `DATABASE_ADMIN_URL` | Exact Neon direct owner connection, verified TLS |
| `DB_APP_PASSWORD` | Unique protected application-role password |
| `DB_POOL_MAX` | `8` |
| `SESSION_SECRET` | Stable random secret of at least 32 characters |
| `DOCUMENT_ENCRYPTION_KEY` | Existing 32-byte document key, 64 hex characters |
| `AUTH_PROVIDER` | `firebase` |
| `FIREBASE_PROJECT_ID` | `together-a1e32` |
| `FIREBASE_API_KEY` | Private server REST configuration |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Service-account JSON from `together-a1e32` (same project_id) |
| `STORAGE_DRIVER` | `cloudinary` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Exact private provider values |
| `LOW_MEMORY_MODE`, `DATA_DIR` | `1`, `/tmp/together` (scratch files only) |
| `CLIENT_IP_HEADER`, `TRUSTED_PROXY_HOPS` | `cf-connecting-ip`, `3`; verify actual host behavior |
| `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL` | Real public operator/contact details |

Leave `DATABASE_URL` unset so the app derives its unprivileged connection.
Leave emulator settings, local auth, SMTP credentials and live Stripe keys unset.
`RENDER_EXTERNAL_URL` supplies the real assigned origin at build and runtime.
The startup uses it when `APP_URL` is unset. Never invent an onrender.com URL.
Once verified, record the exact origin in production client configurations and
GitHub's `TOGETHER_APP_URL`. All clients use this single origin; no separate
permissive CORS configuration is needed.

## Startup and acceptance

`node scripts/render-start.mjs --config-check` validates fields without network
access. Actual startup applies pending transactional migrations, validates the
least-privilege app role/RLS, tests real private Cloudinary upload/read/HEAD/range/
anonymous denial/delete, and checks Firebase Auth Admin connectivity. It stops
on failure. None of these checks alone proves public email delivery.

Before enabling release publication, record actual results for:

1. Public HTTPS health, registration and received verification email.
2. Login on two devices, logout, reset email/password and session invalidation.
3. Profiles/interests/feed/posts/comments/reactions/search/notifications.
4. Messaging, private-media isolation, communities and permitted club workflows.
5. Image upload, authorized reads, non-owner denial, and persistence after redeploy.
6. Shared database accounts, unprivileged-role isolation and a protected backup.
7. PWA manifest/icons, offline fallback, install/update behavior and iPhone Safari.
8. Actual quotas and Free/Spark/no-card status on every provider.
9. Rebuilt native packages, signatures/checksums and working public download links.

The `firebase-auth` GitHub Actions job runs the Auth Emulator with the explicit
`demo-together` project and no real credentials. To run it locally:

```sh
npm install --prefix tools/firebase-emulator firebase-tools@15.39.0 --ignore-scripts --no-audit --no-fund
node tools/firebase-emulator/node_modules/firebase-tools/lib/bin/firebase.js emulators:exec --only auth --project demo-together --config tests/firebase-emulator.json "node tests/firebase-auth.test.mjs"
```

Local Auth Emulator tests use a fresh local PostgreSQL database and test-only
identities. They prove regression behavior, not cloud email delivery or public
backend acceptance.

## Payments (optional, later)

The €0 deployment runs on FREE only: with no `STRIPE_*` variables every member
is on FREE and the pricing page says paid plans aren't on sale yet. Stripe has
no monthly fee; it only takes a fee per payment. To sell the paid plans:

1. The Products already exist in Stripe: TOGETHER PREMIUM `prod_VpP9YJqJHnrvP9`
   and TOGETHER CLUB `prod_VpP9IYrhvi4Gli` (set in `render.yaml` and
   `.env.local`). From the Stripe account that holds them (Dashboard → Developers
   → API keys, same test/live mode as the Products), copy the secret key into
   `04_APP/.env.local` as `STRIPE_SECRET_KEY`, then run `npm run stripe:setup`.
   By default it only reads: it checks both Products and writes the matching
   active recurring Price IDs (`STRIPE_PRICE_PREMIUM_MONTHLY`,
   `STRIPE_PRICE_PREMIUM_YEARLY`, `STRIPE_PRICE_CLUB_MONTHLY`, …) into
   `.env.local`. It never creates Products and never guesses: with several
   candidate Prices it stops and asks for `--premium-monthly-price=price_…`
   (and the same for the other slots). A missing Price is created only with
   `-- --create-missing` (monthly €2.99 / €9.99; yearly only when you give
   `--premium-yearly=<cents>`). A live key may read; creating anything in live
   mode also needs `--live`.
2. In Stripe → Developers → Webhooks, add the endpoint
   `<your verified Render origin>/api/stripe/webhook` with the events listed in
   `scripts/stripe-setup.mjs` (`WEBHOOK_EVENTS`), or run
   `npm run stripe:setup -- --webhook` with `APP_URL` set to that origin.
3. In Render → the service → Environment, add `STRIPE_SECRET_KEY`,
   `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRODUCT_PREMIUM`,
   `STRIPE_PRICE_PREMIUM_MONTHLY` (and `STRIPE_PRICE_PREMIUM_YEARLY`),
   `STRIPE_PRODUCT_CLUB`, `STRIPE_PRICE_CLUB_MONTHLY`. Optional:
   `STRIPE_PORTAL_CONFIGURATION`. Keep `STRIPE_PRICE_PLUS` / `STRIPE_PRICE_MASTER`
   set while anyone still pays for those earlier plans.
4. Redeploy. Admin → Subscriptions shows each plan as on sale only once its
   Price is confirmed in Stripe, and lists incoming webhook events.

Live keys (`sk_live_…`) are refused unless `STRIPE_ALLOW_LIVE=1` is set on purpose.

## Domain, HTTPS, search engines and app install

- **HTTPS.** Render serves the `….onrender.com` address over HTTPS by itself.
  `next.config.ts` adds HSTS only when the build sees an `https://` origin, from
  `APP_URL` or `RENDER_EXTERNAL_URL`.
- **Own domain (later).**
  1. In Render, open the service, then Settings → Custom Domains. Add the
     domain and create the DNS records Render shows. Render issues the
     certificate.
  2. Set `APP_URL=https://<your domain>` and redeploy. The value is built into
     `robots.txt`, `sitemap.xml`, e-mail links and HSTS, so a new build is
     needed.
  3. Add the domain to Firebase → Authentication → Authorized domains.
  4. If payments are on, move the Stripe webhook endpoint to the new origin.
- **Google.** Only public pages are allowed in `robots.txt`: `/`, `/download`,
  `/signup`, `/login` and `/legal/`. Member areas, the admin area and `/api/` are
  disallowed. The sitemap is served at `/sitemap.xml`. Once the final address is
  live, follow `docs/PUBLIC_LAUNCH_GUIDE.md` → "Google Search Console": verify
  with a DNS TXT record (own domain) or with the HTML tag through the optional
  `GOOGLE_SITE_VERIFICATION` variable (`….onrender.com`), then submit
  `<origin>/sitemap.xml`.

  On Render Free the service sleeps when idle, so the first request after a
  pause is slow.
- **Install as an app (PWA).** The manifest is served at `/api/manifest`; the
  service worker is `/sw.js`, with `/offline.html` as the offline page. The
  service worker is registered only in production builds and in a secure
  context (HTTPS). Check install and update on Android Chrome, and "Add to Home
  Screen" on iPhone Safari (acceptance item 7).
- **Owner console.** `together-admin` is not part of this Blueprint and is not
  deployed. To host it later, see `together-admin/README.md` → Production: it
  needs its own private service with an `https://` `ADMIN_URL`,
  `ADMIN_ALLOWED_IPS`, its own secrets, and the owner's strong password and 2FA
  set up before the first start.

## Limitations

Firebase handles account emails only. Other custom SMTP notifications are not
configured; in-app notifications remain. Parental consent uses a shareable
one-time link and requires the named guardian's verified adult account before
showing the request or accepting a decision. A child cannot approve their own
request. The existing jurisdiction/age policy still needs owner legal review.

Payments are unconfigured. TURN relay service, guaranteed cross-network calling,
continuous background scheduling and unlimited media are not provided by this
free setup. The owner-admin app remains separate and is not publicly deployed.
Production releases stay unpublished until the real shared backend is tested.
