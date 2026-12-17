# TOGETHER — zero-cost launch status

11 December 2026 · Europe/Berlin

**Public backend: not deployed. Verified HTTPS application URL: none.**
Production releases remain unpublished. No paid plan, trial, card, domain,
subscription or live payment was activated by this work. Expenditure: **€0.00**.
The selected providers are Neon Free, Firebase Authentication Spark, Cloudinary
Free, Render Free and GitHub Free. The previous email/storage proposal is superseded.

## External state

| Service | Actual verified state |
|---|---|
| GitHub | Public [ffbfhf229-collab/TOGETHER](https://github.com/ffbfhf229-collab/TOGETHER), branch `main`; existing unrelated repositories untouched. Source/history previously uploaded. Provider integration changes currently await review and source verification. |
| Neon | Free project `ancient-mud-68128815`, PostgreSQL 18, Frankfurt, production branch `br-old-shadow-bhej5t2w`, database `neondb`. 26 migrations applied to a confirmed empty cloud database. App role `together_app` has no superuser/RLS bypass; 72 public tables use RLS; owner-admin schema access denied. |
| Firebase | Spark project `together-6e20b`; email/password enabled, web app registered, REST key stored privately. Dedicated `together-auth` service account created with Firebase Authentication Admin only. |
| Firebase private key | Owner answered YES to the specific replacement-key approval. Create was submitted once; Google Cloud confirms active replacement key `26f9cdd032a0555b95c676a96450b35e93c21665` and reports download filename `together-6e20b-26f9cdd032a0.json`. The browser returned no local download path. The destination `.env.firebase-service-account.json` remains absent. Exact Git ignore entry and untracked status were reverified. No key contents were opened, displayed, uploaded or committed; no additional key was generated. |
| Cloudinary | Free account confirmed; real authenticated upload/read/HEAD/range, anonymous-access denial and test-object deletion passed. Private credentials stored outside Git with restricted local ACL. |
| Render | Hobby workspace/no card previously confirmed. Creation form prepared for the correct repository, Frankfurt and explicitly selected $0 Free. Not submitted. Unsubmitted form now uses Firebase Authentication and Cloudinary; obsolete S3/SMTP rows were removed. Correct repository and $0 Free selection rechecked. |
| Public API and accounts | No publicly accessible app/API exists yet. Real cloud Firebase email delivery, public registration/login and cross-device app acceptance remain untested. |
| Production downloads | Not published. `TOGETHER_APP_URL` remains unset. |

## Latest Firebase security audit

The owner explicitly approved the replacement JSON key. **Erstellen / Create**
was submitted once for `TOGETHER Authentication`, project `together-6e20b`.
Google Cloud shows the replacement active and confirms the download filename
`together-6e20b-26f9cdd032a0.json`. The browser's bounded download waiter returned
no file path. The requested protected destination is still absent. The owner
must locate that exact download using the browser's own download interface and
place it at `04_APP/.env.firebase-service-account.json`, without opening it.
The existing unrecovered key also remains active; neither key was revoked or
deleted. No further key will be created under this approval.

The full accessible Windows user profile, Downloads, OneDrive, local temporary
and public locations were searched by filename again without opening key files.
No existing key file was found. Browser internal download history remains
inaccessible under browser security policy; no bypass was attempted.

Current audit results:

- Firebase Spark **$0/month** and enabled email/password provider verified.
- Dedicated account has exactly Firebase Authentication Admin assigned.
- Public GitHub repository owner reverified as `ffbfhf229-collab`; current remote
  main is `03fc9fb`. No other repository was modified.
- Gitleaks: no detected secrets in 14 reachable/reflog commits, 627 publishable
  files, public files or the latest compiled frontend assets. Known private
  deployment values also did not match publishable source.
- Six ignored local test logs contained one-time guardian-consent tokens.
  Those URLs were redacted, as were local emulator action URLs. No logs/files
  were deleted. Final scan of 128 logs found no detected secrets or known
  private deployment credential values. Private server credential files are
  intentionally excluded from publication and are not public assets.
- Error reporting and hosted startup now redact secret environment values,
  private-key-shaped text, credential URLs, API keys and token query values.
  Next dev omits incoming request URLs containing sensitive action parameters.
- 19 configuration/redaction tests, 8 local Firebase/isolated-PostgreSQL checks,
  type checking, targeted lint and production compilation passed. The local
  Firebase emulator sends no real emails and is not public deployment evidence.

One replacement private key was generated with explicit approval. Its contents
were not accessed or transmitted by the agent. No paid billing was activated.
Public deployment, live Firebase administration/email
verification and production releases remain blocked pending the protected key
and subsequent real hosting/acceptance steps. The owner's current instruction
prohibits agent transmission of private-key contents; no upload to Render is
performed under that instruction.

## Integration and checks

The server uses Firebase REST/Admin SDK for registration, password login,
verification/reset emails and session validation. Provider credentials, ID tokens
and private signed media URLs never go to frontend code. The app keeps its opaque
HTTP-only session cookie and stores Firebase session cookies encrypted in
PostgreSQL. Firebase-disabled/revoked identities fail closed; local password
fallback is not allowed in hosted mode. Existing local accounts are not linked by
email automatically. Account deletion has a durable provider-cleanup queue.

Cloudinary assets use authenticated raw delivery behind existing media API
permissions. Image decoding/re-encoding and metadata stripping remain; encrypted
verification documents retain their existing key. No local members/media were
copied into the new cloud database. The shared admin, safety and assistant edits
were preserved; the separate owner-admin app is not publicly deployed.

Completed checks for the current integration:

- 15 hosted-configuration tests: reject localhost, missing auth/storage values,
  emulator configuration, unverified/pooled database connections and live payments.
- 8 local Firebase Auth Emulator integration checks with fresh PostgreSQL:
  registration/linkage, verification, shared login, logout, guardian authorization,
  password reset, session revocation and account deletion/provider cleanup.
- Real Neon migration/role/RLS checks and real Cloudinary private-storage self-test.
- Combined source type checking and lint pass (six existing admin lint warnings).
- 18 S3 regression tests and 155 existing API checks pass against isolated local data.
- Browser coverage: 58 journeys passed in the full run; after correcting a
  hydration wait, the failed iPhone assistant journey and its skipped profile
  journey both passed in a focused rerun. Production compilation then passed.
- Safety/assistant unit checks: 69 and 61 passed; GitHub workflow syntax passed.
- Publishable source secret scan: no leaks found. These checks do not prove a
  deployed public backend.

Previous public-source QA built and tested Windows/Linux packages. Android passed
APK build/lint/signature/install/start/uninstall in
[run 48830685921](https://github.com/ffbfhf229-collab/TOGETHER/actions/runs/48830685921).
Those packages use QA fixtures and are not production downloads. macOS runner
availability and production package verification remain outstanding.

## Remaining launch work

1. Recover the exact approved Firebase key through the owner's browser download
   interface, without displaying or committing it. The current instruction also
   forbids uploading/sharing its contents; no transfer is performed under that instruction.
2. Complete secure server configuration, update the Render form, verify the repo
   owner again, and deploy explicitly Free. Capture the actual assigned HTTPS URL.
3. Authorize the exact real hostname in Firebase and test received verification/
   reset emails, login/logout, profiles/feed/posts, messages, communities, allowed
   club workflows and private image access on the public app. Redeploy and confirm
   persistence; verify backups, quotas and operator details.
4. Configure that verified origin for every client, run all production package
   tests, and publish only verified release assets with checksums/signatures.

Free hosting sleeps and quotas can suspend service. Firebase account emails do
not provide general custom SMTP notifications. In-app notifications remain.
Parental consent uses a one-time share link requiring the named verified adult
account. Jurisdiction/age policy and operator legal details still require review.
Payments, paid AI providers and TURN relays are unconfigured. No unlimited uptime,
unlimited storage, guaranteed calls or universal iPhone IPA is claimed.

See [DEPLOY_RENDER.md](DEPLOY_RENDER.md) for exact configuration and acceptance
steps. No deployment URL has been invented.
