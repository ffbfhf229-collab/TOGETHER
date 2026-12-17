# TOGETHER ADMIN

The owner's private control centre for TOGETHER. It is a separate Next.js app in `04_APP/together-admin`. It has its own routes, styles, sign-in and API, and it uses the dependencies installed in `04_APP`.

The console has exactly one administrator, the owner. It has no sign-up, no invitations and no way to add another admin. A TOGETHER member account, including one with the main app's `admin` role, never gets access. Every API route checks the owner's session on the server.

## Start it (development)

From `04_APP`:

```powershell
$env:ADMIN_TEMP_PASSWORD = Read-Host 'Choose a unique initial owner password' -MaskInput
npm run admin:setup
Remove-Item Env:ADMIN_TEMP_PASSWORD
```

```powershell
npm run admin:dev
```

Then open http://127.0.0.1:3100.

- **`admin:setup`** writes `together-admin/.env.local`:
  - the session secret and the encryption key;
  - the scrypt hash of the temporary password (never the password itself);
  - the URL.

  It never changes a key that is already set, and it prints key names only.
- **The temporary password** is used only to create the owner the first time someone signs in. After that the owner row in the `owner_admin` schema is the source of truth.
- **The database** is the embedded PostgreSQL (`npm run together` starts it). Migration `db/migrations/0024_owner_admin.sql` must be applied first: `npm run db:migrate`, or any start of the main app.
- **Appearance.** The sun/moon button switches dark/light; Auto follows the operating system. The preference persists in the appearance cookie (`tga_theme`).

## Windows application

Double-click `../dashboard-admin/dist/dashboard.exe`, keeping its complete distribution folder together. It starts the production console automatically. See [desktop launch and rebuild instructions](../dashboard-admin/README.md). Production password and MFA requirements still apply.

## Owner commands

```powershell
npm run admin:owner -- status
```

| Command | What it does |
| --- | --- |
| `status` | Shows the owner, 2FA, lockouts and active sessions (no secrets) |
| `set-password` | Sets a new password (asked for twice, hidden) and ends all sessions |
| `enable-2fa` | Prints a TOTP secret and link for an authenticator app, asks for a code, and ends all sessions |
| `disable-2fa` | Lost device: turns off 2FA and ends all sessions. Under production rules nobody can sign in again until `enable-2fa` is run |
| `unlock` | Clears sign-in lockouts |
| `revoke-sessions` | Ends every session |

## Production

The production rules apply when `NODE_ENV=production` or `ADMIN_ENFORCE_PRODUCTION_RULES=true`. Nothing can turn them off in a production build.

- **Password.** The password must be strong: at least 14 characters, three of lower case, upper case, digits and symbols, at least 8 different characters, and no common words or the temporary password. Otherwise sign-in answers `weak_password`.
- **2FA.** It must be on, otherwise sign-in answers `mfa_setup_required`. After the password, the session waits for a 6-digit code, and a code can be used only once.
- **`ADMIN_URL`** must be `https://…`. With https the cookie becomes `__Host-tga_session` (Secure, HttpOnly, SameSite=Strict), and pages send HSTS and `upgrade-insecure-requests`.
- **`ADMIN_ALLOWED_IPS`** is recommended: only those client addresses reach the console. Behind Render's proxy, keep `TRUSTED_PROXY_HOPS=1`.
- **Order.** Set the strong password (`npm run admin:owner -- set-password`) and run `npm run admin:owner -- enable-2fa` **before** the first production start.

Build and start: `npm run admin:build`, then `npm run admin:start`.

## Configuration

Every key is described in [`.env.example`](.env.example). Shared values (`DB_*`, `DATABASE_*`, `STRIPE_SECRET_KEY`, `APP_URL`) come from `../.env.local` unless they are set here. In `.env` files, write every `$` as `\$`.

The integrations are optional. Without them the pages say "not configured" and never show made-up figures.

- **Stripe.** `ADMIN_STRIPE_SECRET_KEY` should be a restricted, read-only key. The console never writes to Stripe. Pending charges are never counted as paid. Revenue is shown apart from the Stripe balance. If Stripe can't be reached, figures come from the webhook records in the database, and the page says so.
- **Render.** `RENDER_API_KEY` and `RENDER_SERVICE_ID` enable deploys and rollbacks.
  - Each one needs the word typed back (DEPLOY or ROLLBACK), the password and a reason.
  - Only one can run at a time.
  - A deploy shows as live only when Render reports it live.
- **GitHub.** `GITHUB_REPOSITORY` plus an optional read-only `GITHUB_TOKEN` show commits and CI runs, including the failing step of a broken build.

## Security

- **Sessions.** Sessions are server-side; the cookie holds a random token and the database holds only its hash.
  - A session ends after 30 minutes idle or 8 hours in total, when the browser changes, at sign-out, or at the next sign-in.
  - The session cookie has no Max-Age, so closing the browser ends it.
- **Sign-in throttling.** 5 wrong passwords from one address lock that address for 15 minutes. Repeat offences double the lock, up to 24 hours. 25 failures in total pause all sign-ins for 15 minutes.
- **Writes** need:
  - a same-origin request (Origin and Sec-Fetch-Site);
  - a CSRF token bound to the session;
  - a reason for every action that changes something.
- **Rate limits.** Each session is limited to `ADMIN_RATE_LIMIT_PER_MINUTE` requests per minute. Deploys, rollbacks and announcements have tighter limits of their own.
- **Audit log.** It is append-only and hash-chained; the database refuses UPDATE, DELETE and TRUNCATE. Moderation history and sign-in events are protected the same way. Security & Audit Logs shows whether the chain is intact.
- **Secrets.** No secret reaches the browser or the logs. Pages send a strict CSP with a nonce, `frame-ancestors 'none'`, and `noindex`.

## Tests

From `04_APP`:

```powershell
npm run test:admin
```

```powershell
npm run test:admin-ui
```

```powershell
npm run admin:typecheck
```

- **`test:admin`** runs the API tests in three phases: pure helpers, development rules, then production rules (https, IP allow list, 2FA). They use a throw-away database (`together_admin_test`) and fake Stripe, Render and GitHub servers. The real database and real providers are never touched.
- **`test:admin-ui`** runs the browser tests in Edge (port 3195) with the same throw-away setup.
- Stop any admin dev server first. Set `KEEP_ADMIN_TEST_DB=1` to keep the test database for inspection.
