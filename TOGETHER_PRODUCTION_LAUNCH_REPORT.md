# Archived commercial production launch assessment

> **Superseded by the owner's latest strict €0 instruction.** This historical
> paid proposal is not the active deployment plan and is not authorized for
> activation. Current status: [zero-cost launch report](TOGETHER_ZERO_COST_LAUNCH_REPORT.md)
> and [free deployment guide](DEPLOY_RENDER.md). No paid service was activated.

11 December 2026 · Europe/Berlin

**Launch status: NOT READY / NOT PUBLISHED.** This archived proposal has been superseded by the current free deployment plan. Existing application
source and design were retained. No paid plan, trial, domain, payment method,
hosted resource or real charge was activated by this work. Actual spending: €0.

## The nine requested answers

| Question | Current answer |
| --- | --- |
| Public website URL | None deployed or reserved; no address is claimed available |
| Hosting provider and exact plan | Proposed, not activated: Render **Pro workspace** plus one **1c-2g Node web service** (1 CPU, 2 GB RAM) |
| Database provider and plan | Proposed, not provisioned: **Neon Launch PostgreSQL**, direct connection, least-privilege app role; private Neon Object Storage |
| Monthly operating costs | Actual €0 while undeployed. Initial modeled infrastructure: **$71.08/month before tax**, variable usage and excluded items detailed below; this is not a fixed-price quote |
| What works | Existing local functionality passes automated checks; production service behavior is unverified |
| Still requires configuration | Private GitHub publication/Render authorization, hosting cost approval, provider accounts, production secrets, database/storage, sender approval, Stripe test credentials, public verification and operational/security gates |
| Can real users register/use it now? | **No public service currently exists.** Local registration/login tests do not establish public access |
| Is Stripe ready for production? | **No.** Integration exists, but live account/settings and real test-mode integration checks remain incomplete; additional billing correctness gaps are listed below |
| Free infrastructure limitations | Render Free sleeps, loses local files, has quotas and no production recommendation; Neon Free can suspend at monthly limits; neither is selected as the final commercial architecture |

## Public access and commercial hosting

GitHub source privacy and website access are separate. A **private source
repository** can deploy a publicly reachable website. Render workspace access
controls deployment administration, not whether visitors need developer
accounts. Visitors should see the landing page and create their own TOGETHER
accounts; member features appropriately require those app accounts.

The requested final architecture is not a Hobby/personal setup. Render prices
its Pro workspace at $25/month, separately from application compute. The
proposed 1c-2g service costs another $25/month. A $7/month 0.5c-512mb service
exists, but 512 MB gives little margin for SSR, image uploads and concurrent
password hashing; it is not the recommended starting capacity here.
[Current Render pricing](https://render.com/pricing),
[compute plan IDs](https://render.com/docs/compute-plans).

Render is technically compatible with this app's Node runtime, native image
processing, route handlers and persistent SSE connections. Its Free service is
publicly reachable in principle, but the provider explicitly advises against
production use. It sleeps after 15 minutes, has cold starts, ephemeral files,
750 monthly instance-hours, and no free persistent disk. Free Render Postgres
expires after 30 days. Paying for a workspace alone does not remove Free compute
limitations. [Render Free documentation](https://render.com/docs/free).

A functional, limited public free deployment is possible in principle using
external persistent data services. That would not satisfy the requested final
reliability/plan requirements. No complete architecture meeting **all** current
requirements at €0 was verified, so no free preview has been substituted for the
commercial launch. Koyeb also labels its Free instance unsuitable for production.
Oracle Always Free VMs are a possible self-managed alternative, but signup/card
requirements, capacity and idle reclamation remain obstacles; nothing was
provisioned. This is not a claim that every possible provider is impossible.
[Koyeb limits](https://www.koyeb.com/docs/reference/instances),
[Oracle signup](https://www.oracle.com/cloud/free/faq/),
[Oracle capacity/reclamation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).

## Proposed architecture and reviewable configuration

`04_APP/render.production.example.yaml` is an **unapplied paid-resource draft**.
It is not the automatically discovered `render.yaml`, and no deployment was
submitted. It declares the existing app, Node build/start commands, 1c-2g
compute, automatic Git deployments, `/api/health`, actual HTTPS `APP_URL` input,
private S3-compatible storage, and server-only secret inputs. The Pro workspace
is a separate account setting; the YAML cannot create it implicitly.

The existing `render.yaml` remains the previous free-test configuration and is
not the selected final architecture. Do not deploy it as a production substitute.

| Layer | Planned behavior |
| --- | --- |
| Frontend/backend | Existing Next.js app on one always-on Node service; public landing/signup/login, protected app APIs; no separate localhost API origin |
| Database | Durable hosted PostgreSQL, 22 existing migrations, RLS, `together_app` without superuser/BYPASSRLS; administrator credential restricted to migration/operator workflows |
| Files | Private external object storage; images/messages/documents remain behind `/api/media/[id]`; no member uploads on ephemeral server disk |
| Authentication | Database-backed sessions, HTTPS Secure/HTTP-only cookies, scrypt passwords, verification/reset flows, guardian checks |
| Realtime | PostgreSQL LISTEN/NOTIFY to app SSE; direct PostgreSQL connection retained; validate reconnects and access revocation before release |
| Jobs | Existing idempotent maintenance loop on the always-on service initially; cross-instance behavior and durable cleanup retries require work before scaling |
| Deploys | Private GitHub repository, credential review before push, automatic Render builds; actual public origin at build and runtime |
| Health/logging | Existing database-checking health route and structured server error hook; configure alert destination and verify actual hosted logs without exposing member data |
| Backups | Provider recovery plus scheduled independent database and media backups, preserved encryption key, and a tested restore; not yet configured |

Neon documents SQL-created roles with ordinary privileges, while Console/API
roles may inherit administrator privileges. The application role must be
created/checked by the existing migration workflow rather than casually created
as an administrator in the console. No real hosted migration has run.
[Neon roles](https://neon.com/docs/manage/roles).

## Costs and financial decision

Prices below are USD. No EUR conversion is promised; payment-provider FX and
the account's tax treatment are unknown. Estimates assume a 31-day month (744
hours), one production branch, no paid domain and no developer previews left
running. Paid plans do not inherit Free allowances.

| Service | Initial modeled use | Monthly pre-tax estimate |
| --- | --- | ---: |
| Render Pro workspace | Production workspace controls, separate from compute | $25.00 |
| Render Node web service | One 1c-2g instance | $25.00 |
| Neon Launch database compute | 0.25 CU × 744 h × $0.106/CU-hour | $19.716 |
| Neon database storage | 3 GB × $0.35/GB-month | $1.05 |
| Neon recovery history | Assumed 1 GB changes × $0.20/GB-month | $0.20 |
| Neon private Object Storage | Assumed 5 GB × $0.023/GB-month | $0.115 |
| **Modeled infrastructure total** | **Rounded once at total** | **$71.08** |

Neon storage/history/compute are metered and vary with actual workload; the
model is not a capacity guarantee or spending cap. Its Free plan has 100
CU-hours/month, versus 186 CU-hours for the modeled always-on 0.25 CU database.
Health probes and realtime queries mean that relying on long database idle
periods is unsafe here. [Neon current prices and limits](https://neon.com/pricing).

Germany's standard VAT is 19%. **If** that rate is charged on the modeled total,
the illustrative amount is **$84.59/month**. This is not a determination of the
owner's tax liability: billing address, VAT registration, invoicing and any
reverse-charge treatment must be established before purchase. No billing/tax
details were entered. [German VAT statute](https://www.gesetze-im-internet.de/ustg_1980/__12.html).

Not included in those totals: independent backup storage, snapshots, mail above
a provider's free allowance, domains/sender-domain needs, TURN relay, payment
processing/Billing fees, extra instances/branches, traffic overages, paid
monitoring or support. The exact complete operating bill therefore remains
unquoted. Brevo Free may cover initial transactional email after sender/account
approval; delivery has not been tested. R2 is an alternative media store with
usage billing and is not authorized/enabled. No additional paid product is
required merely for a static frontend split or Redis; the current app does not
need those at launch.

Spend controls must be configured before paid provisioning. Neon spending
notifications alone **do not stop charges**; project consumption quotas can
suspend compute and have metric/reporting caveats. They are not a universal
hard dollar cap covering media storage and all other providers. A cost alert
must not be described as a hard budget limit.
[Notifications](https://neon.com/docs/introduction/spending-notifications),
[consumption quotas](https://neon.com/docs/guides/consumption-limits).

**Financial blocker:** the authorized budget remains €0. No commercial hosting
purchase is approved. The proposal above is ready for review, not activation.

## 100 users, 1,000 users and scaling

These are planning scenarios, not measured hosted capacities. Registered
accounts, daily active users and concurrent requests are different quantities.
Re-test if real activity, uploads or concurrency exceeds the assumptions.

| Target | Explicit assumption | Starting resource hypothesis |
| --- | --- | --- |
| 100 registered users | About 10 concurrently active; mostly text/photos; 3 GB DB and 5 GB retained media in the cost model | One Node instance, 1 CPU/2 GB; 0.25 CU DB; app SQL pool 8 plus listener; test bursts of signups and uploads |
| 1,000 registered users | About 100 concurrently active; 10 GB DB/20 GB media; more chat/search activity | Test one larger or two 1 CPU/2 GB app instances; model 0.5 CU DB; validate cross-instance events, scheduling, connection limits and query plans first |
| Beyond | Actual traffic, data growth and p95/p99 latency drive decisions | Shared PostgreSQL/object storage let app instances grow without rewriting the frontend; move scheduled/queued work out of web processes when needed |

For the second row, two app instances plus the modeled larger DB/media amount
to **$118.59/month pre-tax** (illustratively $141.12 with 19% VAT), before the
excluded items and overages. This is an example, not a recommendation to start
two instances now or a promise of 1,000-user capacity.

The new scrypt parameters require roughly 128 MiB per concurrent hash; four
hashes can account for roughly 512 MiB before Node, SSR and image buffers.
Uploads may hold tens of MB plus decoded pixels. A 512 MB process is therefore
a poor margin for commercial signup/image bursts. CPU time and RSS still need
measurement on the chosen host. No claimed hosted benchmark was fabricated.

Current request patterns also matter: Planet polls while searching, voice-room
views poll/heartbeat, badges refresh, and community views refresh. Full-text
search/feed queries need `EXPLAIN (ANALYZE, BUFFERS)` on realistic production
data. SSE sockets are not one database connection per user, but each app has a
SQL pool/listener. Keep connection headroom for migration, backups and jobs;
monitor pool wait time before increasing it.

Suggested acceptance exercise after hosting exists: 10 then 100 active clients
with the real feed/chat/search mix, sustained SSE connections, signup bursts and
concurrent uploads. Record p95 API latency, error rate, RSS, CPU, pool waits,
slow queries, media transfer and reconnection behavior. Stop before saturating
real users. Suggested thresholds (to agree before testing): <1% unexpected
errors, p95 ordinary API reads <1 s, no OOM/restarts, and no lost committed data.

## Security fixes made in this turn

1. `/api/realtime?voice=...` previously accepted a known room UUID without a
   community-membership check. It now rejects malformed IDs, non-voice channels,
   outsiders, ineligible minors and accounts awaiting guardian consent; only
   active community members can subscribe to eligible rooms. Regression tests
   exercise refusals and successful delivery to an authorized member.
2. Stripe subscription entitlements now require a configured Price ID.
   Unrecognized/missing Prices cannot grant a paid plan through plan metadata.
   Signed webhook fixtures cover both refusal cases while existing valid plan
   and idempotency tests remain in the suite.
3. New passwords use scrypt `N=131072, r=8, p=1`; existing hashes remain readable
   and upgrade only after a correct login. Login locks/rechecks the stored hash
   before creating the session, preventing an upgrade from overwriting a
   concurrent password reset. Regression coverage checks old/new hash behavior
   without logging passwords/hashes. [OWASP password guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
4. HTTPS/HSTS configuration now recognizes Render's HTTPS origin when no
   explicit `APP_URL` is set. An isolated configuration check confirmed that
   fallback emits the HSTS header. Actual public HTTPS still needs verification.

No local user database, secrets or document encryption key was changed. The new
tests use isolated disposable PostgreSQL data and generated test credentials.
The production Blueprint draft contains no inline secret values and was parsed
locally as YAML. Config backups are in `_backup/production-prep-2026-12-11`.

## Existing protections and remaining launch blockers

Existing mechanisms include schema validation, origin checks, database-backed
rate limiting, server authorization, parameterized SQL, RLS, HTTPS-aware session
cookies, encrypted verification documents, upload validation/re-encoding,
privacy settings, teen/adult separation, reporting, bans and staff moderation.
This is not a claim of exhaustive security certification.

The following remain explicit release gates, not silently completed features:

- **Public deployment/access:** GitHub browser sign-in/repository setup and
  Render authorization are unfinished. No private source has been pushed, and
  no public service/database/bucket exists from these sessions.
- **Credentials and sender:** production DB/storage, SMTP and Stripe test
  credentials are absent locally. Configure only actual application variables
  in host secret fields; preserve `DOCUMENT_ENCRYPTION_KEY` for existing data.
  Verify inbox delivery for signup, reset and guardian messages. Outbox files
  do not count as delivered mail.
- **Stripe correctness:** signature checking and existing idempotent updates
  work locally, but subscription snapshot handling still needs protection from
  out-of-order state changes/reconciliation. Stripe does not guarantee event
  order. Promotion settlement needs amount/currency/ownership checks against
  the stored quote; full/partial refunds, disputes and failure/recovery require
  further implementation/review and real test-account coverage.
  [Stripe event ordering](https://docs.stripe.com/webhooks#event-ordering),
  [subscription events](https://docs.stripe.com/billing/subscriptions/webhooks).
- **Existing open streams:** initial subscription access is now checked, but
  existing SSE connections need revocation/revalidation when membership,
  session, ban or guardian status changes. Initial authorization alone must
  not be considered proof of immediate revocation.
- **Resource/abuse limits:** multipart and JSON parsing require streaming body
  ceilings and concurrent workload limits; current content-length/schema
  checks alone do not establish protection from large chunked requests or
  many concurrent hash/upload/SSE requests.
- **Document deletion:** current purge removes DB references before object
  deletion, and storage deletion errors are caught/logged. Add durable retry
  bookkeeping so a failed deletion cannot leave an orphaned encrypted document
  indefinitely; test actual provider deletion/retention behavior.
- **Operational safety:** separate migration/backup privileges from serving
  processes where possible; test deploy overlap and migration serialization.
  Verify rate-limit client headers from the real proxy rather than assuming
  untrusted client headers are safe.
- **Backups and observability:** schedule independent DB/media backups, prove
  restore, configure alerts, verify failure health responses and inspect hosted
  logs/redaction. A health endpoint or paid plan alone is not disaster recovery.
- **Moderation/legal/account ownership:** staff operation, legal operator
  details, privacy/age/guardian policies and incident response remain owner
  responsibilities. Live payments require verified account/settings and the
  previously specified guardian involvement; no live activation was attempted.

## Verification record

Final rerun against the complete code changes, with isolated PostgreSQL and
generated test credentials:

| Check | Actual result |
| --- | --- |
| TypeScript | Pass, exit 0 |
| ESLint | Pass, exit 0 |
| Storage signature/client tests | 18 passed, 0 failed |
| API end-to-end suite | 149 passed, 0 failed |
| Playwright desktop/mobile | 38 passed, 0 failed |
| Production build | Pass, exit 0 |
| Render HTTPS-origin/HSTS configuration | Pass in isolated configuration check |
| Draft production YAML | Parsed; 1c-2g, automatic commit deploys, health path and external storage declared; no inline secrets |
| Configured-secret source scan | 459 candidate files, no configured local secret values matched |

Evidence logs are ignored/local under
`04_APP/data/production-checks/run-1797004142766/logs/`.
The full suite was rerun after the password change; the earlier 148-test API
result is not used as the final result. No production data was used.

No external-device/public HTTPS registration, real Stripe Checkout, hosted
persistence/redeploy or production-log check has succeeded because no public
deployment exists. Local API fixtures are not real Stripe account tests.

## Next decision and execution sequence

The necessary next decision is whether to retain the €0 limit (commercial
publication remains blocked) or approve an explicitly bounded paid hosting
budget after reviewing this proposal. Nothing should be purchased merely
because a draft names a paid plan.

After the financial decision and the remaining code gates: finish private
GitHub setup, provision approved providers, migrate without overwriting local
user data, configure the actual origin/secrets, deploy, and test with separate
real accounts/devices. Verify persistence across restart/redeploy, private
media access, subscription success/decline/failure recovery in Stripe test
mode, live messages, mobile layout, health/logs, backups and restore. Publish
the real URL and mark readiness only after those checks pass.

For the full existing API inventory and previous architecture review, see
`TOGETHER_ZERO_COST_LAUNCH_REPORT.md`. Its free-test deployment choice is
superseded by this report for the final commercial service.
