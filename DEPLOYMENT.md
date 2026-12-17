# Deploying TOGETHER

This guide takes TOGETHER from the local launcher (`START_TOGETHER.bat`) to a
public website. TOGETHER is one Next.js app plus PostgreSQL. It has no other
moving parts, but going public needs a few real services and decisions that
the code can't make for you. They're listed first.

> **Free public test version:** step-by-step on Render Free + Neon Free +
> Firebase Authentication Spark + Cloudinary Free, at zero hosting cost: **[DEPLOY_RENDER.md](DEPLOY_RENDER.md)**
> (`render.yaml` is the Render Blueprint). This file covers a self-managed server.

> **Status:** the app is feature-complete for a web launch, but it is **not
> production-ready until the checklist below is done**: payments, e-mail,
> calls across networks and the legal details are unconfigured out of the box,
> and the age and consent rules need a legal review.

## 1 · Go-live checklist

| | What | Why it matters | Where |
|---|---|---|---|
| ☐ | **HTTPS domain** and `APP_URL=https://…` (set it *before* `npm run build`) | Secure cookies, the service worker and "Install app" only work over HTTPS. HSTS is switched on automatically when `APP_URL` is https. | `.env.local` |
| ☐ | **Secrets**: `SESSION_SECRET` (≥ 32 random bytes), `DOCUMENT_ENCRYPTION_KEY` (64 hex chars), database passwords | Sessions and the encrypted club documents depend on them. Losing `DOCUMENT_ENCRYPTION_KEY` makes stored verification documents unreadable. | `.env.local` (the launcher generates them on first run; keep a copy in a password manager) |
| ☐ | **Database**: a managed PostgreSQL 15+ (`DATABASE_MODE=external`) or the bundled one on a single server | Data durability and backups | §3 |
| ☐ | **Persistent storage** for `DATA_DIR` (uploads, logs, mail outbox) | Uploaded photos, videos, voice messages and documents live on disk | §4 |
| ☐ | **SMTP** (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`) | E-mail confirmation, password reset and **parental consent requests** must actually be delivered | `.env.local` |
| ☐ | **Stripe live keys** + webhook | Paid plans and promotions. Without keys the app says payments aren't set up; nothing is simulated. | §6 |
| ☐ | **STUN/TURN** (`NEXT_PUBLIC_STUN_URLS`, `TURN_URLS`, `TURN_SECRET`) | 1:1 calls and voice rooms across different networks | §7 |
| ☐ | **Operator details** (`OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL`, …) | Imprint and privacy policy (required in the EU/Germany) | `.env.local` |
| ☐ | **Legal review of age and consent rules** | See §8. The default (parental consent under 14) is a product decision, not legal advice. | Admin → Age & consent |
| ☐ | **Privacy policy and terms reviewed** by a lawyer for your jurisdiction | The included texts are a starting point | `src/app/legal` |
| ☐ | **An admin account** (`npm run make-admin -- you@example.com`) and at least one moderator | Reports, club verification and the consent policy need people | — |
| ☐ | **Error monitoring** (`ERROR_WEBHOOK_URL`, optional) and log collection | Know when something breaks | §9 |
| ☐ | **Backups** scheduled and a restore tested | — | §5 |

## 2 · Build and run

Requirements: Node.js 20.9+ (22 LTS recommended), 1 GB RAM minimum.

```
cd 04_APP
npm ci
npm run build            # APP_URL must already be set (robots.txt, sitemap, link previews, HSTS)
npm run db:migrate       # applies db/migrations/*.sql in order; safe to run on every deploy
npm start -- -p 3000     # or: npm run together  (launcher: checks config, DB, migrations, then starts)
```

Run it under a process manager so it restarts on failure, for example a
systemd unit:

```ini
[Unit]
Description=TOGETHER
After=network.target

[Service]
WorkingDirectory=/srv/together/04_APP
ExecStart=/usr/bin/npm start -- -p 3000
Environment=NODE_ENV=production
Restart=always
User=together

[Install]
WantedBy=multi-user.target
```

### Reverse proxy

Put a proxy with TLS in front (Caddy, nginx, a load balancer), and don't
expose port 3000 to the internet directly: rate limits (sign-in, sign-up,
e-mails) rely on the client address the proxy appends to `X-Forwarded-For`.
With more than one proxy in the chain (e.g. a CDN in front of nginx), set
`TRUSTED_PROXY_HOPS` to their number. Also:

* **Realtime** (`/api/realtime`) is a Server-Sent Events stream: turn off
  response buffering and allow long-lived connections.
* **Uploads** go up to 50 MB (videos): allow request bodies of at least 55 MB.

Caddy:

```
together.example.com {
  request_body { max_size 55MB }
  reverse_proxy 127.0.0.1:3000 {
    flush_interval -1
  }
}
```

nginx:

```nginx
server {
  server_name together.example.com;
  client_max_body_size 55m;
  location /api/realtime {
    proxy_pass http://127.0.0.1:3000;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 1h;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
  # listen 443 ssl; ssl_certificate …; (e.g. via certbot)
}
```

### One server or several?

* **One server** (simplest): embedded or external PostgreSQL, `DATA_DIR` on the
  same machine.
* **Several app instances**: use an external PostgreSQL, put `DATA_DIR` on
  shared storage (NFS, a mounted volume), and set
  `TOGETHER_DISABLE_MAINTENANCE=1` on all instances but one, so the
  housekeeping loop runs once. Realtime (PostgreSQL `LISTEN/NOTIFY`) and rate
  limits (stored in the database) already work across instances. Event
  reminders are claimed row by row inside the database, so even two loops
  running at the same time never send one twice.

## 3 · Database

* **External (recommended for production):** any PostgreSQL 15+ (Supabase,
  Neon, RDS, your own). Set `DATABASE_MODE=external`, `DATABASE_ADMIN_URL`
  (owner connection, used only for migrations) and `DATABASE_URL` (role
  `together_app`, which is subject to Row Level Security). `npm run db:migrate`
  creates the `together_app` role (password `DB_APP_PASSWORD`, no superuser,
  no RLS bypass) and applies the schema and policies.
* **Embedded:** the launcher runs PostgreSQL 18 from `node_modules` with data
  in `DATA_DIR/postgres`. Fine for a single server; you own the backups.
* Migrations are plain SQL in `db/migrations`, applied in order and recorded,
  so `npm run db:migrate` is safe on every deploy. **Back up before each
  deploy that brings new migrations.**
* `npm run db:audit` is a read-only security check: every table the app role
  can reach must have Row Level Security switched on and at least one policy,
  the app role must own nothing and have no superuser, RLS-bypass or
  role-creation rights. It exits with an error otherwise, so it fits in CI.

## 4 · Storage

Everything uploaded lives under `DATA_DIR/storage`:

* every file is identified by its bytes (magic numbers), never by its name;
  images are re-encoded and their metadata stripped;
* club verification documents are encrypted with `DOCUMENT_ENCRYPTION_KEY`
  (AES-256-GCM), only staff can open them (every view is audit-logged), and
  they're deleted 30 days after the decision.

Keep `DATA_DIR` on a persistent disk and include it in backups.

Hosts whose disk is temporary (Render, most container platforms) must use an
S3-compatible bucket instead: `STORAGE_DRIVER=s3` with `S3_ENDPOINT`,
`S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
(Cloudflare R2, Neon Object Storage, Backblaze B2, Supabase, MinIO, AWS S3).
Files stay private either way: they're only served through `/api/media/…`,
with the same access checks, byte ranges and encryption. `npm run start:render`
tests the bucket (write, read, range, delete) before the app starts. Back up the
bucket separately.

## 5 · Backups

* `npm run db:backup` writes every table as JSON to `_backup/db-<time>/`. With an
  external database, also use its own snapshots or `pg_dump`.
* Copy `DATA_DIR/storage` alongside.
* Schedule both (cron / Task Scheduler) and **test a restore** into a
  separate database before you rely on them.

## 6 · Payments (Stripe)

1. Use live keys (`sk_live_…`) in production, test keys everywhere else.
2. `npm run stripe:setup` creates the products and prices and prints their ids.
3. `npm run stripe:setup -- --webhook` with `APP_URL` set to the https address
   registers `/api/stripe/webhook`; put the signing secret in
   `STRIPE_WEBHOOK_SECRET`.
4. Plans only change when Stripe's webhook confirms a payment. The app never
   grants a paid plan on its own.
5. Subscription Coin rewards are off and set to 0 until the owner sets them in
   the owner console (Economy → Coins economy). They are paid once per paid
   invoice from the verified webhook, taken back after a full refund, and members keep
   Coins they earned after cancelling.

## 7 · Calls (WebRTC)

Audio and video go directly between browsers. Across the internet you need a
STUN server, and behind strict networks (many mobile carriers, offices) a TURN
relay such as coturn with `use-auth-secret`. The server hands out TURN
credentials per member that expire after an hour; `TURN_SECRET` never reaches
the browser.

## 8 · Age verification and parental consent

* The server calculates age from the birth date; nobody can type an age.
* Rules are stored per jurisdiction in **Admin → Age & consent**: a minimum
  age (who can register at all) and a consent age (below it, a parent or
  guardian must confirm by e-mail before the account can do anything social).
* The shipped default is **minimum 13, consent below 14**. That is the
  product requirement, **not** a legal conclusion. For example, GDPR Art. 8
  lets EU countries choose 13–16, and Germany uses 16. Have a lawyer confirm
  the values for each country you launch in and set them in the admin page.
  Every consent record stores the policy version, jurisdiction, timestamps
  and the decision.
* The e-mail confirmation proves that *someone with access to that inbox*
  agreed. It is not identity verification of the parent. Decide with your
  lawyer whether that's sufficient for your audience.

## 9 · Monitoring and logs

* Server errors are written as JSON lines starting with `[error-report]`
  (path, method, route, message, a digest the user sees as "Reference").
  The launcher writes the app's output to `DATA_DIR/logs/app.log`.
* Set `ERROR_WEBHOOK_URL` to receive each server error as a JSON POST. Cookies,
  headers, request bodies and member data are never included.
* `/api/health` returns 200 when the app and database are reachable. Point
  your uptime monitor at it.
* **Housekeeping** runs every 5 minutes inside the app (expired sessions and
  tokens, Planet searches, calls, old notifications, edit history of messages
  after 30 days unless a report is open, plan renewals, and **event
  reminders** about a day and an hour before). Failures are logged with the
  prefix `[maintenance]`. After downtime an administrator can run it at once
  with `POST /api/admin/maintenance` (admins only, recorded in the audit
  log).

## 10 · Search engines and link previews

* `robots.txt` and `sitemap.xml` list only public pages (landing, download,
  sign-up, legal). Member areas send `noindex`.
* Shared links show the generated preview image (`/opengraph-image`).

## 11 · Apps (desktop, iOS, Android)

### Web app (PWA): phones, tablets, any computer

* Installs from `/download` (Install button in Chrome/Edge/Android, *Share →
  Add to Home Screen* on iPhone and iPad, *File → Add to Dock* in Safari on a
  Mac). Needs HTTPS in production.
* The service worker (`public/sw.js`, production only) caches static assets
  and an offline page. It never caches API responses, uploads or member data.
  Bump `VERSION` in `sw.js` when you change the offline page or icons.
* **Update notice:** every build gets an id (`TOGETHER_BUILD`, default: the
  build time). Open pages compare it with `/api/version` every 30 minutes,
  when the tab comes back after 10 minutes, and when the connection returns,
  then show "A new version of TOGETHER is available" with *Reload*. Set
  `TOGETHER_BUILD` (e.g. the git commit) if several servers must agree.

### Desktop app (Windows, macOS): `04_APP/desktop`

A real Electron app (own window, icon, splash screen, app menu, single
instance, offline screen), not a renamed shortcut. It opens the TOGETHER
server it was built for and uses the same accounts and backend.

* **Security:** context isolation, sandbox, no Node.js in the page, only an
  `isDesktop`/`platform` flag exposed; external links open in the system
  browser (`http(s)` only), `file:` and other schemes are ignored;
  navigation stays on the TOGETHER origin. Electron fuses are set at build
  time: no `ELECTRON_RUN_AS_NODE`, no `NODE_OPTIONS`, no inspector flags,
  cookie encryption on, the app only loads from its signed-for asar archive
  with integrity checking. An installed build ignores `TOGETHER_URL` unless
  it points at localhost (for local testing).
* **Build:** `npm run desktop:build:win` (on Windows) or
  `npm run desktop:build:mac` (on a Mac). The installer is copied to
  `public/downloads/desktop/` and `releases.json` records file name, size,
  SHA-256, version and whether it's signed. `/download` and the landing page
  offer a desktop download **only when that file exists** (`/api/releases`).
  Instead of serving the file yourself, `DESKTOP_WINDOWS_URL`,
  `DESKTOP_MAC_ARM64_URL`, `DESKTOP_MAC_X64_URL` (https) can point at a CDN.

| Variable (when building) | Meaning |
|---|---|
| `TOGETHER_APP_URL` | The https address the app opens. Default: `APP_URL` from `.env.local`. A build for `http://localhost:3000` only works on the computer running TOGETHER. |
| `TOGETHER_UPDATE_URL` | Optional https folder that will hold `latest.yml` and the installers (upload them there after each build). Enables automatic updates. Without it, the app checks `/api/releases` and offers the download page when a newer version is published. |
| `CSC_LINK`, `CSC_KEY_PASSWORD` | Code-signing certificate (.pfx for Windows, .p12 for macOS) and its password. |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | macOS notarisation. |

**Accounts and certificates you need for a public release**

* **Windows:** an OV or EV code-signing certificate (from a certificate
  authority such as DigiCert, Sectigo or SSL.com; EV gives SmartScreen
  reputation immediately). Without it the installer works, but Windows
  SmartScreen shows "Windows protected your PC" (*More info → Run anyway*);
  the download page says so and shows the SHA-256 to check.
* **macOS:** an Apple Developer Program membership (99 USD/year), a
  *Developer ID Application* certificate, and an app-specific password for
  notarisation. Build on a Mac. Unsigned Mac builds are blocked by Gatekeeper,
  so don't publish one.
* **Android (Play Store):** a Google Play developer account (one-time fee), a
  Trusted Web Activity or native wrapper, `/.well-known/assetlinks.json` on
  your domain, and an upload key. Not built yet.
* **iOS (App Store):** an Apple Developer account and a native or wrapped app
  that passes App Review. Not built yet.

**Don't add App Store / Google Play links until the apps are actually
published.** The download page says they aren't available yet.

## 12 · Before every deploy

```
npm run typecheck && npm run lint && npm run build
npm run test:e2e          # against a fresh server on port 3199 (needs the database)
npm run db:backup         # if the release contains new migrations
npm run db:migrate
npm run db:audit          # Row Level Security still covers every table
```
