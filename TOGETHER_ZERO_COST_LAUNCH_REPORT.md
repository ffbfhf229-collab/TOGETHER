# TOGETHER — zero-cost launch report

> Commercial launch update: the final architecture in this earlier free-test report is superseded by `TOGETHER_PRODUCTION_LAUNCH_REPORT.md`. No public production deployment is claimed.


Date: 11 December 2026, Europe/Berlin.

**Status: NOT PUBLISHED. Render sign-in completed; setup is stopped at GitHub browser sign-in.**

No public URL, hosted database, storage bucket, production email delivery or real
Stripe test checkout was created or verified in this session. No paid service,
trial, upgrade or payment method was activated. Expenditure by this session:
**€0.00**. A completed, functioning zero-cost production deployment cannot yet be
confirmed. Local tests are not evidence of public deployment.

## Publication status

| Item | Actual result |
| --- | --- |
| Public website URL | None reserved or deployed |
| Free subdomain | Proposed: a provider-assigned `onrender.com` address; actual name requires authenticated reservation |
| Frontend hosting | Proposed Render Free Node web service; not created |
| Backend hosting | Same Next.js Node service; not created |
| Database | Existing local PostgreSQL 18; proposed Neon Free PostgreSQL, not provisioned |
| File storage | Proposed private Neon Free Object Storage bucket; not provisioned |
| HTTPS | Not configured or verified on a TOGETHER public address |
| GitHub | Connector authenticated; browser sign-in still required for the new private repository and Render connection; 8 visible repositories are private, none named TOGETHER. Existing repositories were not altered. Local Git repository initialized previously; local snapshot prepared. No remote configured or push performed |
| Stripe | Local real credentials absent; no live mode enabled and no real payment made |
| Email | SMTP/Gmail credentials absent; tests use local outbox only |
| Google Search Console | No property verified or sitemap submitted |
| Sitemap URL | Implemented `/sitemap.xml`; no public absolute URL exists yet |
| Monitoring | Existing health route and server error logging; no public monitoring service configured |

The requested `together.pages.dev`, `together.netlify.app` and
`together.onrender.com` addresses could not be retrieved by the web tool.
That does **not** prove availability or ownership. None is claimed available.
Provider-side name reservation remains necessary after login.

## Architecture audited

Deployable source is `04_APP`. Media production source, original deliverables,
the existing `data` directory and `_backup` are outside the deployment scope.
The app was preserved; no feature was removed or replaced with a placeholder.

| Area | Existing implementation and deployment consequence |
| --- | --- |
| Frontend | Next.js 16.5.0 App Router, React 19.3.1, TypeScript, Tailwind 4, Motion, SWR; server-rendered member pages and public landing page |
| Backend | Next.js route handlers and `src/server`; 135 API route files expose 203 explicitly exported HTTP method handlers |
| Database | `postgres` client, PostgreSQL 18 locally, 22 ordered SQL migrations. Transaction-local user/system context and row-level security; app role `together_app` must remain unprivileged |
| Authentication | `accounts.ts`, `auth.ts`, `crypto.ts`, `consent.ts`: scrypt hashes, hashed session tokens in PostgreSQL, HTTP-only SameSite cookies, HTTPS-dependent Secure flag, email verification, password reset and guardian consent |
| API security | Shared `api.ts` wrapper checks authentication, origin, validation and rate limits. Same-origin frontend/API architecture requires no separate CORS origin or OAuth callback |
| Profiles | `profiles.ts`, `me.ts`, profile/user/settings routes; database-backed profile and interest editing, privacy and account preferences |
| Feed | `posts.ts`, `ranking.ts`; PostgreSQL-backed posts, comments, likes, saves, follows and personalized/nearby/trending feeds |
| Friends | `friends.ts`, `planet.ts`, discovery and search routes; friendship requests, matching and age/privacy restrictions |
| Messaging | `chats.ts`, conversation/message routes; direct/group chats, media, read state and typing |
| Realtime | `realtime.ts`: PostgreSQL LISTEN/NOTIFY and `/api/realtime` SSE. Needs direct/session-compatible PostgreSQL access and a persistent Node process |
| Calls | `calls.ts`, call/voice routes; WebRTC signalling, voice/video calls and community voice rooms. Cross-network reliability needs STUN/TURN testing |
| Clubs | `groups.ts` and club/admin routes; applications, verification, documents, members, photos and posts |
| Communities | `groups.ts` and community/channel/voice routes; memberships, roles, channels and invitations |
| Events | `groups.ts`, `reminders.ts`, event routes; registrations, online links, calendar, ICS and reminders |
| Subscriptions | `billing.ts`, billing routes; Plus/Master/Club Checkout, portal, invoices, entitlement sync and promotions |
| Stripe webhook | POST `/api/stripe/webhook` verifies the raw body with Stripe `constructEvent`; missing configuration returns 503, invalid/missing signatures return 400 |
| Uploads | `storage.ts`, `s3.mjs`; local or S3-compatible private objects, magic-byte validation, sharp processing, AES-256-GCM verification documents, access-controlled `/api/media/[id]` |
| Email | `mail.ts`, Nodemailer SMTP/Gmail; falls back explicitly to outbox without delivery |
| Jobs | `instrumentation.ts`, `maintenance.ts`, `reminders.ts`; five-minute in-process housekeeping. Jobs stop while the host sleeps and resume when it runs |
| Deployment | Existing `render.yaml` and `scripts/render-start.mjs`: validate configuration, migrate PostgreSQL, check least-privilege connection/storage, start Next.js. Local launcher remains separate |

This is an architecture and functional-test review, not a penetration test or
an exhaustive security certification of every source line.

## Provider decision and verified constraints

The preferred next attempt is the existing Render Node deployment with Neon
PostgreSQL and private object storage. It preserves current SQL, native image
processing, SSE and application behavior with the fewest unverified adapters.
Provisioning is still required. Render billing was checked in the follow-up: Hobby plan, no card on file, no pending charges.

| Candidate | Evaluation |
| --- | --- |
| Cloudflare Pages | A static export cannot serve this app's authentication, API and database features |
| Cloudflare Workers | Adapter/runtime work remains unverified for scrypt, sharp, SMTP, realtime and scheduled jobs. Free: 100,000 requests/day, 10 ms CPU/request, 128 MB. Not chosen for the current unmodified Node app. [Limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Render Free | Compatible Node runtime and existing configuration. No-card condition must be checked in the account. Sleeps after 15 minutes; cold starts about a minute; ephemeral files; 750 instance-hours/month. No-card bandwidth overages suspend services; build allowance exhaustion disables builds. SMTP ports 25/465/587 blocked. Provider warns against relying on Free for production. Sleeping services return a disallow-all robots response. [Free service documentation](https://render.com/docs/free) |
| Netlify Free | Current plan has 300 credits/month and lists a long-lived Node Server in early access. Plausible fallback, but no deployment/configuration compatibility test was performed. [Pricing and Server details](https://www.netlify.com/pricing/) |
| Vercel Hobby | Current plan is free with function/runtime quotas. Existing permanent listener/timer behavior would require validation/adaptation; not chosen. Current project/usage eligibility not established. [Hobby plan](https://vercel.com/docs/plans/hobby) |
| Neon Free PostgreSQL/storage | Permanent no-card Free plan. Per project: 100 CU-hours/month, 1 GB PostgreSQL, 5 GB Object Storage and shared 5 GB monthly transfer. Database compute suspends on monthly limits; storage-growth operations fail at storage limits. Compute scales to zero after 5 minutes inactive. Restore history up to 6 hours/1 GB changes. Direct connection is required for this app's LISTEN listener; its persistent connection may reduce idle time. [Current pricing](https://neon.com/pricing) |
| Neon storage compatibility | Core signed PUT/GET/HEAD/DELETE and ranged reads are documented; path-style addressing required. Bucket must be private. Versioning/lifecycle configuration is not enforced; document deletion/retention semantics and backups still require verification. Startup storage test must pass against the actual bucket. [S3 reference](https://neon.com/docs/storage/s3-compatibility) |
| Supabase Free | Alternative PostgreSQL and S3-compatible storage, with 500 MB database, 1 GB storage, 5 GB egress and project pausing after inactivity. Role/migration and direct-connection compatibility not tested; not provisioned. [Pricing](https://supabase.com/pricing), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing) |
| Cloudflare D1 | SQLite-compatible; incompatible as a direct replacement for existing PostgreSQL RLS, functions and LISTEN/NOTIFY without a substantial rewrite |
| Cloudflare R2 | Excluded from the €0 requirement: subscription checkout and usage billing apply. Not enabled. [R2 setup/billing](https://developers.cloudflare.com/r2/get-started/) |
| Brevo Free | Candidate SMTP provider: 300 emails/day, no card/time limit; port 2525 is supported. Requires an owner account, sender approval and a working sender identity; none configured. [Free plan](https://help.brevo.com/hc/en-us/articles/208589409-About-Brevo-s-pricing-plans), [SMTP ports](https://help.brevo.com/hc/en-us/articles/10905415650322-Which-SMTP-port-should-I-use-Port-587-465-or-2525) |

Follow-up dashboard verification: Render Hobby, no card on file, no pending
charges or past invoices; included limits are 750 free instance-hours, 5 GB
bandwidth and 500 pipeline minutes per month across the workspace. All showed
zero usage. No paid plan or payment method was added. No uptime-pinging service
was added. Free-tier suspension and missed housekeeping during sleep prevent
any guarantee of continuous production availability at €0.

## Changes completed

1. Expanded `04_APP/.gitignore`: all `.env*` except `.env.example`, common private
   certificates/keys, local provider state, assistant configuration and existing
   data/build exclusions. Checked the actual ignored paths.
2. `render.yaml` now requests the document encryption key securely rather than
   automatically generating one. **The existing `.env.local` and its encryption
   key were not changed.** Added a strict no-R2-billing storage warning.
3. Added a zero-cost correction at the top of `DEPLOY_RENDER.md`, covering
   no-card Render, private Neon storage and preservation of the encryption key.
4. Added the homepage canonical URL and corrected its duplicated brand title.
   Existing typography, design, app features, pricing and data were preserved.
5. Prepared an initial local source snapshot after credential/file review.

Configuration backups are in `_backup/zero-cost-launch-2026-12-11`.
No existing database data, migrations or encrypted documents were overwritten.

## Environment and security status

Only variable names and configuration presence were inspected for reporting;
no secret values are included here. Existing local secrets remain local.

Production needs `APP_URL` set to the eventual HTTPS service address;
`DATABASE_MODE=external`, a direct `DATABASE_ADMIN_URL`, `DB_APP_PASSWORD`,
`SESSION_SECRET`, and the correct `DOCUMENT_ENCRYPTION_KEY`. Runtime application
connections use `together_app`; never use the database owner as the app role.
Do not expose an administrator connection in frontend code.

Persistent uploads require `STORAGE_DRIVER=s3` and `S3_ENDPOINT`, `S3_REGION`,
`S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; retain path-style access.
Use the deployment's private environment fields, not source files or chat.

Email uses `SMTP_HOST`, `SMTP_PORT=2525`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`;
Gmail remains a local alternative, since Render Free blocks its normal port.
No claim is made that a free consumer sender address will pass provider approval.
Sender-domain authentication remains a potential blocker without an owned domain.

Optional test payments use existing `STRIPE_SECRET_KEY` (test key only),
`STRIPE_WEBHOOK_SECRET`, and the existing plan Price IDs. Annual Prices are
optional; never fall back to monthly for an annual purchase. Keep
`STRIPE_ALLOW_LIVE` absent. Guardian involvement is required for the minor
owner's live commercial arrangements; live setup is outside this launch.

The app does not use `AUTH_SECRET`, `EMAIL_API_KEY`, `FRONTEND_URL` or
`BACKEND_URL`; these were not invented or configured. Legal operator fields,
optional TURN and error-webhook settings still need owner input.

Pre-commit review covered application source/assets only: no local data,
outbox, backups, `.env.local`, certificates or assistant state were staged.
Configured local secret values had no matches in candidate source files.
Pattern scanning found only the published AWS sample credential in storage
signature-reference tests. This is a useful check, not a proof of absence of
every possible secret. Nothing has been pushed or exposed on a public host.

## Tests actually performed in this session

Tests used a separate local PostgreSQL cluster on port 54339 with throwaway
credentials and test data under `04_APP/data/zero-cost-checks`. Existing local
user data was not used for those tests. Test email was outbox-only. Test Stripe
events were SDK-signed fixtures, not a connection to a real Stripe account.

| Check | Measured result |
| --- | --- |
| `npm run typecheck` | Pass, exit 0 |
| `npm run lint` | Pass, exit 0 |
| `npm run test:storage` | 18 passed, 0 failed; local signature-verifying S3 server and published signing vectors |
| `tests/e2e.mjs` | 145 passed, 0 failed; isolated real local PostgreSQL and local Next development server |
| Playwright desktop + mobile projects | 38 passed, 0 failed; desktop 1360×900, phone 375×812; no desktop Electron project run |
| `npm run build` | Pass, exit 0; Next.js 16.5.0 production build |
| Local production homepage | HTTP 200; corrected title, canonical, JSON-LD and CSP/frame/content-type security headers present |
| Local production `/robots.txt` | HTTP 200 |
| Local production `/sitemap.xml` | HTTP 200; member/private routes absent |
| Local production `/opengraph-image` | HTTP 200, image returned |
| Public application/HTTPS/production DB | NOT TESTED: no deployment exists |
| Real email delivery, links received in inbox | NOT TESTED: no mail provider credentials |
| Actual Stripe success/decline Checkout, webhook delivery, portal | NOT TESTED: no test account credentials/public endpoint |

The local production smoke server bound only to `127.0.0.1:3298` and was stopped
after checks. The current local build correctly contains the local origin;
**rebuild with the actual public `APP_URL` before deployment** so canonical,
sitemap, sharing metadata and email links cannot point to localhost.
One homepage request took 204 ms on this PC; that is not a public performance,
mobile-network or load-test result.

Coverage observed in the suites:

| Requested feature | Local result | Public result |
| --- | --- | --- |
| Homepage, registration, login/logout, password reset, email-code/link flow | Covered and passed; email read from test outbox | Untested |
| Profile editing, interests, onboarding and personalized feed | Covered and passed | Untested |
| Posts, image upload, likes/comments, follows and friend discovery | Covered and passed | Untested |
| Private/group messaging, notifications and realtime events | Covered and passed | Untested |
| Club application/verification, community channels and events | Covered and passed | Untested |
| Search, member pages and subscription pages | Covered and passed | Untested |
| Stripe signature handling, subscription status and duplicate event fixtures | Covered and passed | Real account/Checkout untested |
| Desktop/mobile routes, overflow and browser error assertions | 38 browser tests passed | Untested |
| Real cross-network voice/video calls and closed-browser push | Not verified; closed-browser push not implemented | Untested |

Local logs: `04_APP/data/zero-cost-checks/logs/` (`api.log`, `ui.log`,
`e2e-server.log`, `ui-test-server.log`, `build.log`, `production-smoke.log`).
Logs stay ignored and were not uploaded. No public backend logs exist to inspect.

## SEO and Google status

Public landing content, metadata descriptions, canonical homepage, Open Graph,
generated sharing image, FAQ structured data, sitemap and robots routes exist.
Member layout uses noindex; sitemap excludes member content. Local HTTP smoke
checks passed. Google verification requires the actual published origin and
owner's Search Console access. No verification token was fabricated, no
sitemap submitted and no indexing/ranking promise made. Render's sleep-time
robots response may impede crawling even after publication.

## Remaining bugs, limitations and incomplete launch items

- No failing local suite was observed. This does not establish that all real
  service integrations, concurrency or edge cases work in production.
- No hosted resources, reserved subdomain, public HTTPS endpoint or production
  database connection exist from this session.
- Persistent-upload restart/redeploy verification must be repeated with the
  actual private bucket and actual hosted database; the S3 test server is not
  production storage.
- Existing encrypted documents need a deliberate backup/data-copy plan with
  the preserved key. No private local user data was migrated automatically.
- Actual email sending/verification/reset/guardian messages and sender
  approval remain incomplete; local outbox files are not successful delivery.
- Stripe currently has no usable real test credentials in local config. Real
  success, decline, 3-D Secure, webhook delivery and subscription/portal testing
  remain incomplete. No payments were switched to live mode.
- Background reminders/cleanup do not run while the free server sleeps.
  A persistent LISTEN session and housekeeping may use database compute beyond
  an idle-only estimate. Measure the actual budget before wider release.
- Scheduled remote backups and restore drills are not set up. Existing JSON
  backup scripts do not themselves establish a complete tested disaster restore.
- Restrictive-network calls need a verified TURN service; none provisioned.
  Closed-browser push and native mobile store releases are not implemented.
- Operator/legal details are blank locally. Existing age/guardian policies and
  public launch documents still require owner review; no legal compliance claim.
- No public load test, Lighthouse measurement, uptime alert or concurrent-user
  capacity result exists. Free plans may pause/suspend at their limits.

## Exact account-owner handoff

Render registration/sign-in was completed by the owner. The signed-in billing
page confirmed Hobby, no card on file, no pending charges and no past invoices.
The New Web Service form requires a connected Git provider; GitHub is not yet
connected to Render. No service or public URL was created.

The next owner step is **sign in to GitHub in the open GitHub tab**. It is at
GitHub's login page, returning to the new-repository form. The existing GitHub
connector session does not sign this browser or Render into GitHub. No password,
token or recovery code belongs in chat. Repository creation/authorization has
not been submitted. Tell this chat when signed in.

After GitHub sign-in, continue with the following steps:

1. Create a dedicated **private** GitHub TOGETHER repository or identify an
   intended existing private one. The connector can read existing repositories
   but exposes no repository-creation operation; CLI GitHub login is absent.
   No unrelated private repository was repurposed.
2. Establish permanent Neon Free account/project and private storage credentials
   in provider secret fields; never use an unclaimed expiring database as production.
3. Securely configure database, preserved encryption key, SMTP and Stripe TEST
   values; perform owner-required sender/account activation outside chat.
4. Push the checked source privately, create the Free Node service, reserve its
   actual address, set the HTTPS origin and rebuild. Run real migrations and
   startup storage/connection checks without overwriting local user data.
5. Exercise the actual public feature checklist, inspect hosted logs, verify
   restart persistence, email inbox delivery and Stripe test success/declines.
   Recheck repository privacy and €0 billing conditions.
6. Only after those pass, verify the Search Console URL property and submit the
   actual sitemap. Update this report with real URLs and real results.

No paid service or live payment was activated by this session. The account-owner
handoff is a blocker, not a successful production publication.

## API inventory from the actual source

Paths below are implementation paths, **not claims of deployed endpoints**.
Square brackets denote Next.js dynamic parameters. Authorization and query/body
requirements are defined in the corresponding `04_APP/src/app/api/.../route.ts`.

| Methods | Path |
| --- | --- |
| GET, PATCH | `/api/account/consent` |
| POST | `/api/account/delete` |
| GET | `/api/account/export` |
| GET, POST | `/api/account/guardian` |
| GET, DELETE | `/api/account/sessions` |
| GET | `/api/activities` |
| GET | `/api/admin/audit` |
| GET | `/api/admin/clubs` |
| GET, PATCH | `/api/admin/clubs/[id]` |
| GET, PATCH | `/api/admin/communities` |
| GET, PUT, DELETE | `/api/admin/consent-policies` |
| GET | `/api/admin/events` |
| PATCH | `/api/admin/events/[id]` |
| GET, POST, PATCH | `/api/admin/interests` |
| POST | `/api/admin/maintenance` |
| GET, POST, DELETE | `/api/admin/moderation-terms` |
| GET | `/api/admin/posts` |
| PATCH | `/api/admin/posts/[id]` |
| GET | `/api/admin/reports` |
| PATCH | `/api/admin/reports/[id]` |
| GET | `/api/admin/stats` |
| GET, PATCH | `/api/admin/subscriptions` |
| GET, PATCH | `/api/admin/support` |
| GET | `/api/admin/users` |
| GET, PATCH | `/api/admin/users/[id]` |
| PATCH | `/api/applications/[id]` |
| POST | `/api/auth/change-password` |
| GET | `/api/auth/consent-policy` |
| POST | `/api/auth/forgot-password` |
| GET, POST | `/api/auth/guardian-consent` |
| POST | `/api/auth/login` |
| POST | `/api/auth/logout` |
| GET | `/api/auth/me` |
| GET | `/api/auth/nickname` |
| POST | `/api/auth/resend-verification` |
| POST | `/api/auth/reset-password` |
| POST | `/api/auth/signup` |
| POST | `/api/auth/verify-email` |
| POST | `/api/auth/verify-email/code` |
| GET | `/api/badges` |
| GET | `/api/billing` |
| POST | `/api/billing/checkout` |
| POST | `/api/billing/portal` |
| GET, POST | `/api/billing/promote` |
| PATCH | `/api/billing/subscriptions/[id]` |
| POST | `/api/billing/sync` |
| GET | `/api/blocks` |
| GET, POST | `/api/calls` |
| GET, PATCH | `/api/calls/[id]` |
| POST, GET | `/api/calls/[id]/signal` |
| GET | `/api/calls/ice` |
| PATCH, DELETE | `/api/channels/[id]` |
| GET, POST | `/api/clubs` |
| GET, PATCH | `/api/clubs/[slug]` |
| POST, DELETE | `/api/clubs/[slug]/join` |
| GET, PATCH | `/api/clubs/[slug]/members` |
| GET, POST, DELETE | `/api/clubs/[slug]/photos` |
| GET | `/api/clubs/[slug]/posts` |
| GET, PATCH, POST | `/api/clubs/[slug]/verification` |
| DELETE | `/api/comments/[id]` |
| GET, POST | `/api/communities` |
| GET, PATCH, DELETE | `/api/communities/[slug]` |
| POST | `/api/communities/[slug]/channels` |
| POST, DELETE | `/api/communities/[slug]/join` |
| GET, PATCH | `/api/communities/[slug]/members` |
| GET | `/api/communities/[slug]/posts` |
| GET, POST | `/api/conversations` |
| GET, PATCH | `/api/conversations/[id]` |
| POST, DELETE | `/api/conversations/[id]/members` |
| GET, POST | `/api/conversations/[id]/messages` |
| POST | `/api/conversations/[id]/read` |
| POST | `/api/conversations/[id]/typing` |
| GET | `/api/conversations/search` |
| GET | `/api/dashboard` |
| GET | `/api/discover` |
| GET, POST | `/api/events` |
| GET, PATCH | `/api/events/[id]` |
| GET | `/api/events/[id]/calendar` |
| GET | `/api/events/[id]/participants` |
| POST, DELETE | `/api/events/[id]/register` |
| POST, DELETE | `/api/events/[id]/save` |
| GET | `/api/feed` |
| GET, DELETE | `/api/feed/preferences` |
| GET | `/api/friends` |
| DELETE | `/api/friends/[id]` |
| GET, POST | `/api/friends/requests` |
| PATCH | `/api/friends/requests/[id]` |
| POST | `/api/friends/search` |
| POST | `/api/friends/skip` |
| GET | `/api/health` |
| GET | `/api/interests` |
| GET, POST | `/api/invites` |
| GET | `/api/manifest` |
| GET | `/api/media/[id]` |
| POST, DELETE | `/api/members/[id]/block` |
| POST, DELETE | `/api/members/[id]/follow` |
| GET, PATCH, DELETE | `/api/messages/[id]` |
| PUT, DELETE | `/api/messages/[id]/reactions` |
| GET, POST | `/api/notifications` |
| POST | `/api/onboarding` |
| GET | `/api/onboarding/suggestions` |
| GET, POST, DELETE | `/api/planet` |
| GET, PATCH | `/api/planet/matches/[id]` |
| POST | `/api/posts` |
| GET, PATCH, DELETE | `/api/posts/[id]` |
| GET, POST | `/api/posts/[id]/applications` |
| GET, POST | `/api/posts/[id]/comments` |
| POST, DELETE | `/api/posts/[id]/feedback` |
| POST, DELETE | `/api/posts/[id]/hide` |
| POST, DELETE | `/api/posts/[id]/like` |
| GET | `/api/posts/[id]/participants` |
| POST, DELETE | `/api/posts/[id]/save` |
| POST | `/api/posts/[id]/share` |
| GET | `/api/posts/quota` |
| POST | `/api/posts/views` |
| PUT, DELETE | `/api/profile/location` |
| GET, PATCH | `/api/profile/me` |
| GET | `/api/realtime` |
| GET | `/api/releases` |
| POST | `/api/reports` |
| GET | `/api/search` |
| GET, PATCH | `/api/settings/preferences` |
| GET, PATCH | `/api/settings/privacy` |
| POST | `/api/stripe/webhook` |
| GET, POST | `/api/support` |
| POST | `/api/uploads` |
| GET | `/api/users/[nickname]` |
| GET | `/api/users/[nickname]/clubs` |
| GET | `/api/users/[nickname]/events` |
| GET | `/api/users/[nickname]/follows` |
| GET | `/api/users/[nickname]/friends` |
| GET | `/api/users/[nickname]/posts` |
| GET | `/api/version` |
| GET, POST | `/api/voice/[channelId]` |
| POST, GET | `/api/voice/[channelId]/signal` |
