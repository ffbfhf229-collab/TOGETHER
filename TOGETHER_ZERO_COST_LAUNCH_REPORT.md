# TOGETHER — current zero-cost deployment status

11 December 2026 · Europe/Berlin

**Backend: NOT DEPLOYED. Public HTTPS application URL: none verified.**
Production GitHub Releases and installers remain unpublished under the owner's
latest instruction. No paid plan, trial, card, domain, subscription or real
payment was activated. Actual expenditure by this work: **€0.00**.

This report and [DEPLOY_RENDER.md](DEPLOY_RENDER.md) supersede the archived
commercial proposal. A usable public backend has not yet been established;
local tests and client package tests do not prove cloud persistence or email.

## Actual external state

| Item | Verified state |
|---|---|
| GitHub account/repository | Public [ffbfhf229-collab/TOGETHER](https://github.com/ffbfhf229-collab/TOGETHER), owner verified with GitHub CLI and Render's repository selector; default branch `main`. Existing unrelated repositories untouched. |
| Source/history | Existing app source and sanitized public history uploaded. Original local history and backup preserved. Secrets, local member data and binaries are excluded from Git. |
| Render workspace | Hobby, no card on file, no pending charges/invoices. Dashboard shows 750 instance hours, 5 GB bandwidth and 500 pipeline minutes/month, currently zero usage. |
| Render service | Creation form prepared for the verified repository, `main`, Frankfurt, explicitly selected **$0/month Free**, build/start commands, health path and non-secret environment settings. **Not submitted or deployed**; required provider credentials are absent. |
| Neon | GitHub sign-in reached the Neon Console authorization screen for `ffbfhf229-collab`, requesting read-only email access. Owner account authorization/signup is pending. No project/database/bucket provisioned. |
| Brevo | Login page opened; owner sign-in/signup, transactional activation and verified sender are pending. No SMTP delivery verified. |
| Public backend/HTTPS | No service exists, so there is no actual backend URL to provide or put in production client configurations. |
| GitHub `TOGETHER_APP_URL` | Intentionally unset until a real public backend passes acceptance checks. |
| Releases | No production release published. QA artifacts are temporary authenticated CI artifacts, not public end-user releases. |

## Selected zero-cost architecture

One Render **Free** Node service serves both Next.js pages and API, using a
Neon **Free** PostgreSQL database and **private Free Object Storage**, plus
Brevo **Free** SMTP on port 2525. Existing authentication, PostgreSQL RLS,
posts, messaging, clubs and communities remain in the same backend. Desktop,
Android and iPhone/iPad PWA clients will use one verified HTTPS origin.

- [Render Free](https://render.com/docs/free): sleeps after 15 idle minutes,
  approximately one-minute cold starts, temporary filesystem, no persistent disk.
  Without a payment method, usage exhaustion suspends services or blocks builds
  instead of billing. Render explicitly advises against relying on Free for
  production availability. Its free PostgreSQL expires in 30 days and is excluded.
- [Neon Free](https://neon.com/pricing): permanent no-card plan, 1 GB database,
  100 CU-hours/month, 5 GB private Object Storage and 5 GB shared transfer/project.
  At 0.25 CU the compute budget covers about 400 active hours/month. Persistent
  listeners and periodic jobs can consume this allowance. Quota exhaustion can
  suspend the backend; no paid upgrade is authorized.
- [Brevo Free](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan):
  300 emails/day, no time limit. Approved sender and actual transactional
  delivery remain unverified. Port 2525 avoids Render Free's blocked SMTP ports.
- [Supabase Free](https://supabase.com/pricing) was evaluated as an alternative:
  smaller database/storage allowances and custom app-role/session-connection
  compatibility need validation; it has not been provisioned.

There is no claim of uninterrupted, unlimited or SLA-backed production at €0.
Do not add cards, paid resources, paid domains, R2 subscriptions, trials,
keep-alive services, prepaid AI credits or automatic upgrades. Existing payment
features remain present but unconfigured; existing paid club-plan restrictions
are retained. Cross-network calls may need TURN, which has not been provisioned.

## Deployment preparation and validation

The host now refuses a localhost/HTTP/placeholder app URL, local/unverified
PostgreSQL connection, pooled Neon LISTEN connection, local S3 endpoint,
ephemeral upload storage, missing email configuration, blocked SMTP ports or
disabled mail TLS. The free Blueprint requests no Stripe credentials.

On actual startup it applies migrations, checks the `together_app` role and RLS,
self-tests real object storage, verifies SMTP login over TLS, then starts Next.js.
SMTP login alone is explicitly not treated as proof of email delivery.
The offline `--config-check` path has **15 passing automated checks**, including
refusal of the former insecure/ephemeral bypass settings. Secrets are not printed.

Existing source verification on GitHub Actions passed type checking, lint,
2 release guards, 18 storage tests, 149 API tests, 51 browser journeys across
desktop/mobile/iPhone WebKit, and production compilation. This validates the
source against isolated test infrastructure, not an external deployment.

Windows and Linux QA packages built and passed package installation/startup
checks on hosted runners, including all three desktop startup/security tests
and startup from the installation packages. Android now also passed build/lint,
APK signature verification, installation, startup against the QA fixture,
web-content assertion and uninstall on an API 35 emulator in
[run 48830685921](https://github.com/ffbfhf229-collab/TOGETHER/actions/runs/48830685921).
Its metadata records `qa: true`, `startupTested: true`, `packageInspected: true`
and `signatureVerified: true`. The APK is 39,858 bytes, SHA-256
`950ec9fe038c03b7c6f8c6efd3a97627933f07d8520f8f077ae584909248f74e`.
macOS Intel/ARM jobs remain queued without an allocated runner. None of these
QA builds is a production installer connected to a public backend.

## Remaining gates

1. Owner completes Neon authorization/signup and Brevo sign-in/signup,
   passwords, terms and email verification. No keys should be sent in chat.
2. Provision Neon Free PostgreSQL and a private Free bucket; activate Brevo
   transactional email and verify an owner-controlled sender. Put exact provider
   values only in protected Render environment fields. Preserve the existing
   document key if migrating encrypted data; local data stays intact.
3. Submit the explicitly Free Render deployment, obtain its actual assigned
   HTTPS origin, and verify database/RLS, storage and email provider checks.
4. Exercise public registration/verification/login/reset on two controlled
   accounts, shared account state across devices, posts/messages/communities/
   allowed club workflows and private uploads. Redeploy and confirm persistence.
   Check quotas and a backup/restore. Record dated actual results here.
5. Set the verified origin in production configurations and GitHub's
   `TOGETHER_APP_URL`; rebuild and verify every platform. Keep production
   publication on hold until backend acceptance and release review are complete.

The full configuration map and acceptance sequence are in
[DEPLOY_RENDER.md](DEPLOY_RENDER.md). No deployment URL has been invented.
