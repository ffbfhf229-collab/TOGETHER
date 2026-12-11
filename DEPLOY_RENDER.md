# Free public test deployment: Render + Neon + Brevo + Stripe test mode

## Strict zero-cost launch — 11 December 2026

For the owner's mandatory €0.00 budget, the R2 option below is **excluded**:
it requires a subscription and bills usage beyond its allowance. Use Neon
Free PostgreSQL and a **private Neon Free Object Storage bucket** instead;
its S3 operations must pass the app's startup storage check before publication.
Keep `S3_FORCE_PATH_STYLE=true` and copy endpoint, region and credentials from
Neon into Render's secret environment fields. Do not make the bucket public.
See [Neon pricing](https://neon.com/pricing) and
[S3 compatibility](https://neon.com/docs/storage/s3-compatibility).

Keep Render on the Free instance and workspace plans with **no payment method**.
Render documents suspension instead of billing for bandwidth overages when no
payment method exists; builds stop at their allowance. If setup asks for a card,
stop. Prefer creating the web service manually if the Blueprint asks for one.
See [Render Free limitations](https://render.com/docs/free).

`DOCUMENT_ENCRYPTION_KEY` now requires secure manual entry in `render.yaml`.
When moving existing encrypted documents, copy the existing key directly from
the protected local environment into the host's secret field. Never generate a
replacement for that data. Keep the local installation and its data intact.

The current launch status and actual checks are recorded in
`TOGETHER_ZERO_COST_LAUNCH_REPORT.md`. Provider accounts, a private GitHub
repository for TOGETHER and public verification are still required. The older
R2, live-payment and upgrade instructions below are background documentation,
not authorization to activate those services for this launch.

This guide puts TOGETHER online as a **public testing version at zero hosting
cost**. Every step is something you do in your own accounts; nothing here
needs a credit card except Cloudflare R2 (a card on file, no charge within the
free allowance; a no-card alternative is in step 3).

> **This is a test deployment, not production.** It runs on free plans that
> sleep, have small limits and no real backups, payments run in Stripe *test
> mode* (no real money), and the legal items in §13 are still open. Don't
> invite the public to rely on it, and don't take real payments with it.

---

## 0 · What runs where

| Part | Where | Free allowance (Dec 2026) |
|---|---|---|
| Web app + API (one Next.js app, `04_APP`) | **Render** web service, plan *Free*, Frankfurt | 512 MB RAM, 0.1 CPU, 750 instance-hours/month; sleeps after 15 min without visitors, ~1 min to wake |
| Database (PostgreSQL, Row Level Security) | **Neon** Free, AWS Frankfurt | 1 GB storage, 100 CU-hours/month (~400 h at 0.25 CU), 5 GB egress/month, sleeps after 5 min idle, 6 h restore window |
| Uploads (photos, videos, voice messages, documents) | **Cloudflare R2** (or Neon Object Storage, step 3) | R2: 10 GB storage, no egress fees |
| E-mail (sign-up codes, password resets, parental consent) | **Brevo** SMTP, port 2525 | 300 e-mails/day, Brevo branding in the footer |
| Payments | **Stripe** test mode | test cards only, nothing is charged |
| Source code | **GitHub**, private repository | free |

How a deploy works: Render pulls the repository, runs
`npm ci && npm run build`, then starts `scripts/render-start.mjs`, which
1. checks the configuration and refuses to start half-configured (missing
   secrets, uploads on the temporary disk, live Stripe keys, a pooled database
   connection, the database owner used as the app's connection…);
2. applies pending database migrations on Neon (each in its own transaction);
3. checks that the app connects as the least-privilege role `together_app`
   with Row Level Security active, and that the upload bucket accepts a write,
   read, byte-range read and delete;
4. starts the web server.

If any check fails, the deploy fails, **the previous version keeps running**, and
the log says exactly what to fix (§12).

Why these pieces: Render's disk is wiped on every deploy and restart, so
nothing may live there. Accounts, messages and settings live in Neon;
uploaded files live in the bucket. Render's free plan blocks the usual mail
ports (25, 465, 587), so e-mail goes through Brevo on port 2525.

---

## 1 · Accounts you need

Create these yourself (use the same e-mail you want to receive alerts on).
Never paste passwords, keys or connection strings into a chat, an issue or a
file in the repository: they go only into the Render dashboard (and your
password manager).

1. **GitHub**: <https://github.com>
2. **Render**: <https://render.com>, sign up *with GitHub* (simplest)
3. **Neon**: <https://neon.com>
4. **Cloudflare** (for R2): <https://dash.cloudflare.com>
5. **Brevo**: <https://www.brevo.com>
6. **Stripe**: <https://dashboard.stripe.com>, used in **test mode** only

Keep a text note (in your password manager) as you go; you'll paste the values
into Render in step 6.

---

## 2 · Database: Neon

1. Neon → **New project**
   * Name: `together`
   * PostgreSQL version: **18** if offered (TOGETHER was tested on 18), otherwise 17
   * Region: **AWS Europe Central 1 (Frankfurt)**: next to Render Frankfurt, data stays in the EU
2. Project dashboard → **Connect**
   * Branch `main`, database `neondb`, role `neondb_owner`
   * **Switch "Connection pooling" OFF.** TOGETHER's live updates (new
     messages, typing, notifications) use PostgreSQL LISTEN/NOTIFY, which a
     pooler doesn't pass through. The start script refuses a `-pooler` host.
   * Copy the connection string. It looks like
     `postgresql://neondb_owner:…@ep-…-…​.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require`
   * Save it as **DATABASE_ADMIN_URL**.
3. Recommended: **Project settings → Compute** → set the maximum compute size
   to **0.25 CU**. The free 100 CU-hours then last ~400 active hours a month.

You don't create tables or users: the first deploy runs all migrations and
creates the app's own role `together_app` with a generated password
(`DB_APP_PASSWORD`). The app never uses the owner role for requests.

---

## 3 · Upload storage

Pick **one**. Both are S3-compatible; TOGETHER talks to them directly and
keeps every file private (members only get files through `/api/media/…`,
which checks who may see them).

### Option A (recommended): Cloudflare R2

Why: no egress fees, and it is separate from the database, so a busy week of
photo views can't use up the database's network allowance.

1. Cloudflare dashboard → **R2 Object Storage** → enable R2 (Cloudflare asks
   for a payment method; the free allowance is 10 GB-month storage, 1 million
   write and 10 million read operations per month, egress free).
2. **Create bucket**: name `together-uploads`, location **Europe** (or
   jurisdiction *EU*), default storage class *Standard*. Leave public access **off**.
3. R2 → **Manage API tokens** → **Create API token**
   * Permissions: **Object Read & Write**
   * Specify bucket: **only `together-uploads`**
   * Create, then copy (shown once):
     * **Access Key ID** → `S3_ACCESS_KEY_ID`
     * **Secret Access Key** → `S3_SECRET_ACCESS_KEY`
     * the **S3 endpoint**, `https://<account-id>.r2.cloudflarestorage.com`
       (for an EU-jurisdiction bucket: `https://<account-id>.eu.r2.cloudflarestorage.com`)
       → `S3_ENDPOINT`
4. `S3_REGION` = `auto`, `S3_BUCKET` = `together-uploads`.

### Option B (no card): Neon Object Storage

Same Neon project, no extra account. **Caveat:** Neon's free 5 GB/month
egress is shared by the database *and* the storage. If photos and videos use
it up, Neon suspends the whole project, **database included**, until the
next month. Fine for a small test group; watch Neon → Usage.

Follow Neon's guide <https://neon.com/docs/storage/get-started> (it uses the
Neon CLI; the project must be in Frankfurt, US East or Singapore):

* create a bucket, e.g. `neon buckets create together-uploads`;
* create a credential with read and write scopes:
  `neon credentials create --scope storage:read --scope storage:write`;
  copy `token_id` → `S3_ACCESS_KEY_ID` and the secret → `S3_SECRET_ACCESS_KEY` (shown once);
* the branch's storage endpoint (`https://br-….storage.….aws.neon.tech`) →
  `S3_ENDPOINT`, its region (e.g. `eu-central-1`) → `S3_REGION`.

### Other S3-compatible providers

Backblaze B2, Supabase Storage, MinIO and AWS S3 work the same way: endpoint,
region, bucket, access key and secret. Path-style addresses are used by
default (`S3_FORCE_PATH_STYLE=false` switches to `bucket.endpoint`).

---

## 4 · E-mail: Brevo

Without e-mail, nobody receives the sign-up code, password resets or
parental-consent requests (the deploy log warns about this).

1. Sign up at Brevo and complete the account profile. New accounts can be
   reviewed by Brevo before they may send.
2. **Senders, domains & dedicated IPs → Senders → Add a sender**: the address
   TOGETHER sends from (e.g. a mailbox you own). Confirm it from the e-mail Brevo sends.
3. **SMTP & API → SMTP** tab:
   * **SMTP server** `smtp-relay.brevo.com` → `SMTP_HOST`
   * **Login** (looks like `…@smtp-brevo.com`) → `SMTP_USER`
   * **Generate a new SMTP key** → `SMTP_PASS` (shown once)
4. `MAIL_FROM` = `TOGETHER <the-sender-you-confirmed@example.org>`
5. `SMTP_PORT` is already `2525` in `render.yaml`. TOGETHER refuses to send
   unless the server upgrades the connection to TLS (STARTTLS), so codes and
   links never travel unencrypted.

Free plan: 300 e-mails a day; Brevo adds its branding. Messages from a
free-mail sender address (Gmail etc.) can land in spam: a sender on a domain
you own, with Brevo's DKIM/DMARC records, delivers best.

---

## 5 · Put the code on GitHub

The repository root is `04_APP` (it contains `render.yaml`). Everything else
in the `TOGETHER` folder (database files, backups, reports, installers) stays
on your computer.

`.gitignore` already keeps out `.env.local` (your local secrets), `node_modules`,
`.next`, `public/downloads/` (the installer is too large for Git) and test output.

1. GitHub → **New repository** → name `together`, **Private**, no README,
   no .gitignore (the project has one).
2. In PowerShell:

```powershell
cd "C:\Users\GBT B560M_V3\Desktop\TOGETHER\04_APP"
```
```powershell
git add .
```
```powershell
git status
```
   Check the list: **no `.env.local`**, no `data`, no `.exe`. Then:
```powershell
git commit -m "TOGETHER: initial import"
```
```powershell
git branch -M main
```
```powershell
git remote add origin https://github.com/YOUR-GITHUB-NAME/together.git
```
```powershell
git push -u origin main
```

Every later `git push` to `main` deploys automatically. Changes that only
touch `desktop/`, `tests/` or `*.md` don't trigger a new build.

---

## 6 · Create the service on Render (Blueprint)

1. Render dashboard → **New → Blueprint** → connect GitHub if asked → choose
   the `together` repository → branch `main`.
2. Render reads `render.yaml` and shows one web service, **together**, plan
   **Free**, region Frankfurt. (If the plan shows anything else, stop: the
   file says `plan: free`.)
3. Render asks for every value marked `sync: false`:

| Variable | Value |
|---|---|
| `DATABASE_ADMIN_URL` | Neon connection string from step 2 (pooling **off**) |
| `S3_ENDPOINT` | step 3 |
| `S3_REGION` | `auto` (R2) or the Neon storage region |
| `S3_BUCKET` | `together-uploads` |
| `S3_ACCESS_KEY_ID` | step 3 |
| `S3_SECRET_ACCESS_KEY` | step 3 |
| `SMTP_HOST` | `smtp-relay.brevo.com` |
| `SMTP_USER` | Brevo SMTP login |
| `SMTP_PASS` | Brevo SMTP key |
| `MAIL_FROM` | `TOGETHER <confirmed-sender@…>` |
| `STRIPE_SECRET_KEY` | `sk_test_…` (step 7.1); leave empty for now if you do Stripe later |
| `STRIPE_PRICE_PLUS` / `_MASTER` / `_CLUB` | `price_…` ids (step 7.2), or empty for now |
| `STRIPE_WEBHOOK_SECRET` | empty for now: it only exists after the first deploy (step 7.3) |
| `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL` | the legal operator shown in the imprint and privacy policy |

   If the form doesn't accept an empty field, enter `none` and replace it
   later under **Environment**.

   Set by `render.yaml`, nothing to enter: `DATABASE_MODE=external`,
   `SMTP_PORT=2525`, `STORAGE_DRIVER=s3`, `CLIENT_IP_HEADER=cf-connecting-ip`,
   `TRUSTED_PROXY_HOPS=3`, `LOW_MEMORY_MODE=1`, `DB_POOL_MAX=8`,
   `DATA_DIR=/tmp/together`, `NODE_VERSION=24`, a public STUN server for calls.
   **Generated by Render:** `SESSION_SECRET`, `DB_APP_PASSWORD`,
   `DOCUMENT_ENCRYPTION_KEY`. `APP_URL` comes from Render's own
   `RENDER_EXTERNAL_URL` (`https://together-….onrender.com`).

4. **Apply**. The first build takes a few minutes. Open the service →
   **Logs**. A good start looks like:

```
[deploy] ✓ Configuration checked · https://together-….onrender.com · Stripe test mode · e-mail smtp · uploads s3
[deploy]   created role together_app
[deploy]   applied 0001_schema.sql
…
[deploy] ✓ 22 migration(s) applied on ep-….eu-central-1.aws.neon.tech
[deploy] ✓ App connects as together_app · Row Level Security on 59 tables · PostgreSQL 18.x
[deploy] ✓ Upload storage works (bucket "together-uploads" at …: write, read, byte range, delete)
[deploy] ✓ Starting the web server on 0.0.0.0:10000
```

5. **Back up the generated `DOCUMENT_ENCRYPTION_KEY` now**: service →
   **Environment** → reveal → copy into your password manager. Club
   verification documents are encrypted with it; if it is lost or changed,
   those documents can't be opened again. Never change it once documents exist.

Your public address is the `onrender.com` URL at the top of the service page.

---

## 7 · Stripe in test mode

Everything here happens with the **Test mode** switch on in the Stripe
dashboard. Test keys start with `sk_test_`; the deploy refuses `sk_live_` keys
(unless you deliberately add `STRIPE_ALLOW_LIVE=1` one day).

### 7.1 Test key
Developers → **API keys** → *Secret key* (`sk_test_…`). Prefer a **restricted
key** later; for the first test the secret key is fine. → `STRIPE_SECRET_KEY`.

### 7.2 Products and prices (the existing plans; prices unchanged)
TOGETHER Plus €2.99/month, Master €7.99/month, Club €9.99/month. The setup
script creates exactly these in your **test** account and prints their ids.
On your computer, put the test key into `04_APP/.env.local`
(`STRIPE_SECRET_KEY=sk_test_…`), then:

```powershell
npm --prefix "C:\Users\GBT B560M_V3\Desktop\TOGETHER\04_APP" run stripe:setup
```

It ends with three lines `STRIPE_PRICE_PLUS=price_…` etc.: copy the ids into
Render (price ids are identifiers, not secrets). It refuses live keys unless you
pass `--live`. (You can also create the three monthly EUR prices by hand under
Product catalog.)

**Yearly billing** stays hidden on the Premium page until you create yearly
prices yourself and set `STRIPE_PRICE_PLUS_ANNUAL` / `STRIPE_PRICE_MASTER_ANNUAL`.
The page then shows the amounts Stripe will actually charge; checkout never
falls back to the monthly price.

### 7.3 Webhook (after the first deploy)
Developers → **Webhooks → Add endpoint**
* URL: `https://together-….onrender.com/api/stripe/webhook`
* Events:
  `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
  `checkout.session.async_payment_failed`, `checkout.session.expired`,
  `customer.subscription.created`, `customer.subscription.updated`,
  `customer.subscription.deleted`, `customer.subscription.paused`,
  `customer.subscription.resumed`, `invoice.paid`, `invoice.payment_succeeded`,
  `invoice.payment_failed`, `charge.refunded`
* Save → **Reveal signing secret** (`whsec_…`) → Render → Environment →
  `STRIPE_WEBHOOK_SECRET` → **Save and deploy**.

The endpoint checks every request's Stripe signature against the raw body
(invalid → 400, not configured → 503). Payments are confirmed only by these
signed events, never by the browser. A repeated delivery changes nothing.

### 7.4 Customer portal
Settings → Billing → **Customer portal** → save the test-mode configuration
once (cancel, switch plan, update card). Without it "Manage subscription" fails.

---

## 8 · First admin

1. Open the site, **sign up** with your own e-mail (adult account), confirm the code.
2. Neon → your project → **SQL Editor** → run (with your e-mail):

```sql
with ctx as (select set_config('app.ctx', 'cli', true))
update public.users set role = 'admin'
  from ctx
 where lower(email) = lower('you@example.com') and deleted_at is null
returning email, role;
```

The database refuses role changes from anywhere else (including the app);
this statement marks itself as an operator action. It should return your
e-mail with `admin`. Reload the site: **More → Admin** appears.

Alternative from your computer: `npm run make-admin -- you@example.com` with
`DATABASE_MODE=external` and `DATABASE_ADMIN_URL` set in that PowerShell
window. Type the connection string through `Read-Host` so it isn't saved in
the shell history:

```powershell
$env:DATABASE_MODE = "external"; $env:DATABASE_ADMIN_URL = Read-Host "Neon connection string"
```

---

## 9 · Verify the deployment (don't stop at "the page loads")

Tick every line. Use two different e-mail addresses and, where it says so,
two devices.

**Server**
- [ ] `https://…onrender.com/api/health` → `{"ok":true,…}`
- [ ] Render Logs show the four `[deploy] ✓` lines from §6.4 and no `[error-report]` lines
- [ ] After the first visitor, Logs show `[proxy] client address from cf-connecting-ip`
      (rate limits see each visitor separately). If it says `(cf-connecting-ip was not present)`,
      tell whoever maintains the app: the fallback (`TRUSTED_PROXY_HOPS=3`) is then in use.

**Registration and sign-in**
- [ ] Sign up on a **phone**: the 6-digit code e-mail arrives (check spam); confirming works
- [ ] Sign up a second account on a **computer**; sign out and back in
- [ ] "Forgot password" e-mail arrives; the link works on the phone
- [ ] Brevo → **Transactional → Logs** shows the e-mails as delivered (delivery is confirmed there, not by the app)

**Persistence** (the important one on free hosting)
- [ ] Upload a profile photo, post a photo, send a photo in a chat
- [ ] Render → **Manual Deploy → Deploy latest commit** (this replaces the server and wipes its disk)
- [ ] After the deploy: still signed in, photos still shown, messages still there
- [ ] Wait > 15 minutes (the service sleeps), open the site (~1 min wake-up): same result

**Messaging and live updates**
- [ ] The two accounts become friends; a direct message arrives on the other device **without reloading**
- [ ] Typing indicator, read state and a notification badge update live
- [ ] A voice message records and plays on the phone; a photo in chat opens only for the two members

**Payments (test mode)**: with the adult, e-mail-confirmed account
- [ ] Premium → Get Plus → Stripe Checkout → card `4242 4242 4242 4242`, any future date, any CVC
- [ ] Back on `/premium/success`, the plan shows **Plus**; Stripe → Webhooks → your endpoint lists the events with **200**
- [ ] Settings → Subscription → Manage → cancel in the portal → after the webhook, the cancellation shows
- [ ] Declined card `4000 0000 0000 0002`: Checkout refuses it, nothing changes in TOGETHER
- [ ] Card needing authentication `4000 0025 0000 3155`: complete the test 3-D Secure screen → plan activates
- [ ] "Boost a public post" checkout completes and the post shows as **Promoted**
- [ ] A member under 18 sees that payments are unavailable

**Mobile and desktop**
- [ ] Phone: home, discover, chat, profile and settings fit the screen (no sideways scrolling); "Add to Home Screen" installs the web app
- [ ] Desktop browser: same pages; keyboard focus visible; dark mode follows the system

**Admin**
- [ ] Admin area opens for your account only; a report from the second account appears in the queue

If a line fails, note it with the time and look at Render → Logs for that minute.

---

## 10 · Running it

* **Logs:** Render → service → Logs. Unexpected server errors are one JSON
  line each, starting with `[error-report]` (path, method, error, top stack
  frames; never cookies, headers, request bodies or member data). Set
  `ERROR_WEBHOOK_URL` to also receive them (any endpoint that accepts a JSON POST).
* **Deploys:** every push to `main`. A failed start never replaces the running version.
* **Changing a variable:** Environment → edit → **Save and deploy**. Variables
  starting with `NEXT_PUBLIC_` are built into the pages: use **Save, rebuild, and deploy**.
* **Backups:** Neon Free keeps 6 hours of history (Neon → Restore). For your
  own copy, on your computer:
  ```powershell
  $env:DATABASE_MODE = "external"; $env:DATABASE_ADMIN_URL = Read-Host "Neon connection string"; npm --prefix "C:\Users\GBT B560M_V3\Desktop\TOGETHER\04_APP" run db:backup
  ```
  (writes every table as JSON to `TOGETHER\_backup\db-<time>`; the bucket is not included).
* **Own domain:** Render → Settings → Custom Domains; then set `APP_URL` to
  `https://your-domain` (links in e-mails and Stripe redirects use it) and
  update the Stripe webhook URL.

---

## 11 · Free-plan limits and what happens at each

| Limit | What you notice | What to do |
|---|---|---|
| Render sleeps after 15 min without visitors | first request takes about a minute; live chats reconnect | expected on Free; a paid instance doesn't sleep. **Don't** add an "uptime pinger": it burns Neon's compute hours |
| Render 750 instance-hours/month (per workspace) | service stops until next month | one free service uses at most ~744 h |
| Render 512 MB RAM | service restarts if exceeded (measured locally: ~180–250 MB under test load) | `LOW_MEMORY_MODE=1` and `--max-old-space-size=384` are set |
| Neon 100 CU-hours/month | when used up, the database stops until next month; the site shows errors | set max compute 0.25 CU (≈400 h); Neon → Usage |
| Neon 5 GB egress/month (DB + Neon storage) | as above, database suspended | prefer R2 for uploads |
| Neon 1 GB storage | writes fail, reads still work | delete test data, or upgrade |
| Neon restore window 6 h | older mistakes can't be undone | `npm run db:backup` before big changes |
| R2 10 GB, 1M writes / 10M reads per month | billed beyond the free allowance | Cloudflare → R2 → Metrics |
| Brevo 300 e-mails/day | further e-mails aren't sent (logged as `[mail] smtp failed`); new accounts are still created and the code screen offers "send again" | spread invitations; a paid plan removes the limit and the branding |
| Stripe test mode | no real money moves | live mode needs §13 first |

None of these limits deletes data at Neon; hitting them pauses the service.

---

## 12 · Troubleshooting (Render → Logs)

| Log line | Fix |
|---|---|
| `✗ … DATABASE_ADMIN_URL points to a connection pooler` | Neon → Connect → pooling **off** → copy again |
| `✗ Database migration failed: password authentication failed` | re-copy the Neon string (Neon → Roles → reset password changes it) |
| `✗ Database migration failed: … endpoint is disabled` / SQLSTATE 53000 | Neon compute hours or egress used up (§11) |
| `✗ … certificate` / `self-signed` | only for a server without a public certificate: `DATABASE_SSL_VERIFY=false` |
| `✗ Uploads need persistent storage` | set `STORAGE_DRIVER=s3` and the `S3_*` values (step 3) |
| `✗ Upload storage check failed: … 403 SignatureDoesNotMatch` / `InvalidAccessKeyId` | wrong access key or secret (copy again, no spaces) |
| `✗ Upload storage check failed: … 404 NoSuchBucket` | `S3_BUCKET` misspelt, or the endpoint is of another account/jurisdiction |
| `✗ Upload storage check failed: … AccessDenied` | the token lacks write/delete on that bucket (R2: *Object Read & Write*) |
| `✗ STRIPE_SECRET_KEY is a LIVE key` | use the `sk_test_…` key |
| `✗ DOCUMENT_ENCRYPTION_KEY must be …` | restore the value you backed up in §6.5 (never generate a new one once documents exist) |
| `✗ DATABASE_URL must connect as together_app` | delete `DATABASE_URL` from Environment (it is derived automatically) |
| `! E-mail uses port 587, which Render's free plan blocks` | `SMTP_PORT=2525` |
| `[mail] smtp failed … code=EAUTH` | Brevo login/SMTP key wrong, or the Brevo account isn't activated yet |
| `[mail] smtp failed … sender` | `MAIL_FROM` must be a sender confirmed in Brevo |
| Stripe dashboard shows webhook **400** | `STRIPE_WEBHOOK_SECRET` doesn't belong to this endpoint (each endpoint has its own) |
| Stripe dashboard shows webhook **503** | Stripe values incomplete on Render (key + three price ids + webhook secret) |
| Build fails with "JavaScript heap out of memory" | Render → Settings → Build Command: `npm ci --no-audit --no-fund && NODE_OPTIONS=--max-old-space-size=3072 npm run build` |

Locally you can check a configuration without serving:
`npm run start:render -- --check` (with the same variables set).

---

## 13 · Not production-ready yet (open items)

Working on the test deployment does **not** mean ready for the public:

1. **Legal review.** The age rules (minimum age 14, parental consent below the
   national age of digital consent) are a product decision, not proof of legal
   compliance. Imprint, privacy policy (Render, Neon, Cloudflare, Brevo, Stripe
   and Google STUN as processors, with data-processing agreements), terms and
   withdrawal rights for subscriptions need a lawyer.
2. **Hosting:** the free Render service sleeps and has 0.1 CPU; Neon Free has a
   6-hour restore window and a monthly compute budget. Production needs paid
   instances, scheduled off-site backups (database **and** bucket) and restore drills.
3. **Payments:** live mode needs an activated Stripe account, tax settings
   (VAT/OSS), live products, a live webhook and a decision on the yearly prices.
   The Creator-Premium / PROMOTE catalog proposed in `STRIPE_IDS_FOR_CLAUDE.md`
   is **not** implemented and needs the owner's decision on prices.
4. **Calls:** only a public STUN server is configured; on strict or mobile
   networks calls need a TURN relay (`TURN_URLS`, `TURN_SECRET`).
5. **E-mail:** a sender domain with SPF/DKIM/DMARC; Brevo Free adds branding.
6. **Monitoring:** connect `ERROR_WEBHOOK_URL`; no uptime alerting is set up.
7. **Desktop app:** the existing Windows installer opens `http://localhost:3000`
   and is unsigned, and it is not part of the repository. For testers, build it
   with `TOGETHER_APP_URL=https://…onrender.com` (`npm run desktop:build:win`),
   publish it as a GitHub Release, and set `DESKTOP_WINDOWS_URL` on Render; the
   download page only lists builds that really exist.
8. **Load:** tested by automated suites, not under real concurrent load.

---

## 14 · What was verified before handing this over, and how

On 11 Dec 2026, on the development PC, with the production build and the exact
start command from `render.yaml` (`node --max-old-space-size=384 scripts/render-start.mjs`):

* **Database like Neon:** a separate PostgreSQL 18 whose database owner is *not* a
  superuser (CREATEROLE/CREATEDB only, like `neondb_owner`), connection string
  with Neon's `channel_binding=require`. All 22 migrations applied; a second
  deploy (role already exists) also passes. This found and fixed a bug: every
  **redeploy** would have failed with "permission denied to alter role".
* **Uploads:** an S3-compatible test server that **verifies every request's
  Signature V4** (wrong secret → 403, wrong bucket → 404); the signing itself
  matches AWS's four published reference signatures (`npm run test:storage`, 18/18).
* **API suite against that setup:** `tests/e2e.mjs` **145 passed, 0 failed**
  (sign-up, e-mail codes, sessions, messaging, live updates, uploads,
  encrypted documents in the bucket, admin, clubs, events, Stripe webhooks with
  Stripe SDK test signatures, idempotent and simultaneous duplicate deliveries,
  yearly checkout refused without a yearly price, account deletion).
* **Restart with a wiped disk:** sessions, password sign-in, messages, uploaded
  avatar and chat photo (byte-identical) and the photo's access control all survived.
* **Browser tests on that server:** 38 passed (desktop 1360×900 and phone 375×812).
* **Rate limits** follow `CF-Connecting-IP`; forged `X-Forwarded-For` values don't reset them.
* **Memory:** server process ~180 MB, peak ~250 MB under the browser tests (limit 512 MB).
* The local install (`START_TOGETHER.bat`, embedded database) still passes the same 145 e2e steps.

**Not verified** (needs your accounts): the real Neon, R2/Neon-storage, Brevo
and Stripe services and Render itself, actual e-mail delivery, real Stripe
Checkout and webhook delivery, Cloudflare's headers in front of Render, and
build time/memory on Render's build machines. §9 is the checklist for that.
