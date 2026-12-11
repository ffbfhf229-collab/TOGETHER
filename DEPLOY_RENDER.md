# Deploy TOGETHER with a strict €0 budget

Status, 11 December 2026: the public source repository is
[ffbfhf229-collab/TOGETHER](https://github.com/ffbfhf229-collab/TOGETHER).
**The backend is not deployed. There is no verified public application URL.**
Production installers and releases remain unpublished until the shared backend
has passed the checks below. See [the launch report](TOGETHER_ZERO_COST_LAUNCH_REPORT.md).

## Selected services

| Purpose | Plan | Limits and behavior |
|---|---|---|
| HTTPS web application and API | Render Hobby workspace, **Free** Node web service | 512 MB; sleeps after 15 minutes without inbound traffic; cold starts about a minute. Workspace includes 750 free instance hours. The current account shows 5 GB bandwidth and 500 pipeline minutes per month. |
| Accounts, posts, messages, clubs and communities | Neon **Free** PostgreSQL, Frankfurt | 1 GB database, 100 CU-hours/month, 5 GB monthly transfer shared with storage/functions. Compute sleeps after 5 minutes idle. At 0.25 CU the allowance covers about 400 active hours/month, not continuous operation. |
| Uploaded files | Private Neon **Free Object Storage**, Frankfurt | 5 GB storage/project. Private, path-style S3 access through the backend; no public bucket or browser credentials. |
| Verification and password-reset email | Brevo **Free**, SMTP port 2525 | 300 sends/day, no time limit. Account activation, approved sender and real delivery must be verified. |
| Source and client distribution | Existing public GitHub repository | Standard GitHub-hosted Actions runners for this public repository; release assets after verification. |

Provider sources checked on 11 December 2026:
[Render Free](https://render.com/docs/free), [Neon pricing](https://neon.com/pricing),
[Neon S3 compatibility](https://neon.com/docs/storage/s3-compatibility),
[Brevo Free limits](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan),
[Brevo SMTP](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP).

These are permanent free plans, subject to provider limits and future changes.
Keep **no payment method**, paid add-ons, credits, trials or automatic upgrades.
Render documents suspension/build blocking instead of overage billing without a
payment method. Neon Free suspends compute at monthly compute/transfer limits;
storage growth fails at its capacity limit. Check usage before inviting users.
Do not upgrade when a quota is reached; keep the service paused or reduce usage.

Render explicitly advises against relying on its Free service for production.
This architecture can support a small public service within its allowances; it
cannot promise uninterrupted availability, an SLA or unlimited growth at €0.
Sleeping also stops scheduled maintenance/reminders. Do not add keep-alive pings.
Persistent data stays in Neon rather than Render's temporary filesystem.

Render Free PostgreSQL is excluded because it expires after 30 days. Supabase
Free is an alternative (500 MB PostgreSQL, 1 GB storage, inactivity pausing), but
its custom app role/session-pooler compatibility still needs validation. The
current app uses PostgreSQL LISTEN/NOTIFY and needs a direct/session connection.
Cloudflare R2, paid disks, paid Render instances, Neon Launch, new domains,
Apple memberships and live payment processing are outside the €0 deployment.

## 1. Owner account steps

Render is signed in on Hobby with no card. Neon and Brevo sign-in pages are open.
The owner must complete passwords, email verification, terms and any CAPTCHA.
Neon's GitHub authorization should identify **ffbfhf229-collab** and requests
read-only email access. Do not use any canceled GitHub account or other repository.
Do not paste connection strings, SMTP keys or passwords into chat or GitHub.

## 2. Provision persistent PostgreSQL and uploads

In Neon Free, create a project named `together`, AWS Frankfurt, PostgreSQL 18.
Keep its compute at the smallest supported size and scale-to-zero enabled.
Do not enable AI Gateway, prepaid credits, paid restore options or an upgrade.
Copy the owner PostgreSQL connection string with **connection pooling off**.
Keep `sslmode=require` (the app upgrades this to verified TLS); never disable
certificate verification. The host migrator creates the unprivileged
`together_app` login and applies the existing ordered SQL migrations.

Create a **private** Object Storage bucket in the same project/region. Record
its exact endpoint, region, bucket and scoped credentials in a password manager.
Use path-style S3 addressing. The application's own startup self-test must
successfully write, read, HEAD, range-read and remove its temporary test object.
Documentation compatibility alone does not count as a successful storage test.

A new cloud database starts empty. Existing local accounts and files stay intact
locally. Moving real local member data requires a separate backed-up migration,
including database records, private media and the **existing** document encryption
key. Never seed the public database with screenshot/test accounts or publish a
local database backup. This deployment does not silently copy local member data.

## 3. Configure real verification email

In Brevo Free, activate transactional SMTP and verify a sender you control.
Use `smtp-relay.brevo.com`, port **2525**, the displayed SMTP login and an
**SMTP key**, not an API key. Keep STARTTLS required. Ordinary SMTP ports 25,
465 and 587 are blocked on Render Free. No paid sender domain is assumed;
confirm what Brevo permits for the owner's verified address before launch.
A dashboard login or SMTP authentication alone does not prove delivery.

## 4. Create only the Free Render web service

Render New → Web Service → the verified repository
`ffbfhf229-collab/TOGETHER`, branch `main`, root directory blank (the repository
root is already the original `04_APP`). Select Node, Frankfurt, **Free**.

- Build: `npm ci --no-audit --no-fund && npm run build`
- Start: `node --max-old-space-size=384 scripts/render-start.mjs`
- Health path: `/api/health`
- Node version: `24`

The checked-in `render.yaml` is an alternative Blueprint with the same Free
settings and no committed secrets. Do not use `render.production.example.yaml`;
it is an unapplied historical paid example. If any setup asks for a card or
paid service, stop that setup instead of accepting it.

Enter these values only in Render's environment/secret fields:

| Variable | Value/source |
|---|---|
| `NODE_VERSION` | `24` |
| `DATABASE_MODE` | `external` |
| `DATABASE_ADMIN_URL` | Exact Neon owner connection string, pooling off, TLS enabled |
| `DB_APP_PASSWORD` | Unique random 32-byte secret; keep stable |
| `DB_POOL_MAX` | `8` |
| `SESSION_SECRET` | Unique random 32-byte secret; keep stable |
| `DOCUMENT_ENCRYPTION_KEY` | Existing protected 32-byte key when migrating documents; a new random key only for a new empty installation |
| `STORAGE_DRIVER` | `s3` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | Exact Neon bucket values |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Private scoped storage credentials |
| `S3_FORCE_PATH_STYLE` | `true` |
| `SMTP_HOST`, `SMTP_PORT` | `smtp-relay.brevo.com`, `2525` |
| `SMTP_USER`, `SMTP_PASS` | Brevo SMTP login/key |
| `SMTP_REQUIRE_TLS` | `true` |
| `MAIL_FROM` | Approved verified sender, e.g. TOGETHER plus the owner's verified address |
| `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL` | Actual operator details; these are displayed in legal pages |
| `LOW_MEMORY_MODE` | `1` |
| `DATA_DIR` | `/tmp/together` (scratch files only; never persistent uploads/database) |
| `CLIENT_IP_HEADER`, `TRUSTED_PROXY_HOPS` | `cf-connecting-ip`, `3`; verify actual trusted proxy behavior before wider use |
| `NEXT_PUBLIC_STUN_URLS` | Optional existing Google STUN URL from `render.yaml`; no paid TURN service |

Leave `DATABASE_URL` unset: it is derived as `together_app` from the admin URL.
Leave Stripe credentials, `ALLOW_EPHEMERAL_UPLOADS`, `ALLOW_INSECURE_APP_URL`,
`DATABASE_SSL_VERIFY=false` and `SMTP_REQUIRE_TLS=false` unset. Do not force
`MAIL_TRANSPORT=outbox`. Core social features do not require payment processing;
features that require an active paid club plan retain their existing restrictions.

`APP_URL` is derived from Render's actual `RENDER_EXTERNAL_URL`. Do not guess or
pre-fill a deployment address. Once a service exists, confirm its assigned HTTPS
origin in the dashboard and test that exact address. All clients share it.

The start command refuses local/HTTP/placeholder application URLs, local or
unverified database connections, local S3 endpoints, ephemeral uploads, missing
mail credentials, blocked SMTP ports and disabled mail TLS. It then checks
migrations, RLS, real storage operations and SMTP authentication before serving.
`node scripts/render-start.mjs --config-check` validates fields without network
access; `--check` runs provider checks without starting Next.js. These commands
consume the current process environment; they do not print secret values.

## 5. Public acceptance checks before releases

Record the actual URL and dated results in the launch report. Until these pass,
keep GitHub production Releases unpublished and `TOGETHER_APP_URL` unset.

1. Request `/api/health` over HTTPS: HTTP 200, `ok: true` from a live database
   query; confirm `/api/manifest`, service worker, icons and no localhost links.
2. Create two owner-controlled test accounts through public registration. Receive
   real verification mail, verify, log out/in, and test password reset. Check
   HTTPS Secure/HttpOnly/SameSite session cookies; never log codes or tokens.
3. Sign into one account on two devices. Check the same profile/posts and separate
   device sessions. Have the other account exchange direct/group messages; test
   access boundaries, realtime delivery and a reconnect after a cold start.
4. Create a post, community and allowed club workflow. Confirm visibility,
   membership and moderation rules; retain existing plan restrictions.
5. Upload an image and a private document. Confirm owner access and denial for
   unauthorized users. Confirm the storage self-test and least-privilege RLS
   checks in deploy logs, without copying credentials into evidence.
6. Restart/redeploy the Render service, wait for a healthy deployment, then check
   the same accounts, posts, messages, community and files still exist. Test a
   normal sleep/wake cycle and record cold-start behavior.
7. Export an encrypted local backup, test a restore in an isolated database, and
   keep its private encryption key separate. Never commit backups or user data.
8. Check Render/Neon/Brevo usage and Free/no-card status. No SMTP delivery, private
   storage or persistence result may be inferred from local tests alone.

Only after successful backend validation, set the GitHub repository variable
`TOGETHER_APP_URL` to that exact verified HTTPS origin, rebuild every client,
verify installation/startup and review the draft release evidence. Production
publication remains on hold under the owner's latest instruction.
