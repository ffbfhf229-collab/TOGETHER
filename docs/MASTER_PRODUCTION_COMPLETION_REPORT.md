# TOGETHER: master production completion report

Date: 2026-12-16. Scope: the "Master production completion, premium redesign, identity verification & security" brief (18 phases).

This report lists only things that were built, run or measured in this session. **TOGETHER is not declared production-ready.** Three things stand in the way: no identity provider is connected, the avatar-frame artwork is missing, and the legal review in section 17 is still open.

Status markers: **Done**: built and tested. **Partial**: built but limited (the reason is given). **Not done**: not built (the reason is given).

---

## 1. Inspected

- **App code:**
  - `04_APP/src`: pages, API routes and `src/server/*`.
  - The migrations up to 0028.
- **Owner console** (`together-admin/`).
- **Tests:** e2e, UI and storage suites.
- **Assets:** brand scripts, sounds (`public/sounds/SOURCES.md`) and the avatar-frame folder.
- **Existing safety code:**
  - age bands
  - guardian consent
  - the chat contact filter
  - the trust and violations system
  - the existing verification module, which had no owner-approval step
- **Platform:**
  - The headers and CSP set in `next.config` / `src/proxy`.
  - Rate limits.
  - The Origin/`Sec-Fetch-Site` CSRF check in `src/server/api.ts`.
  - DB binding: measured with `netstat`. Port 54329 listens only on `127.0.0.1`.

## 2. Implemented

| Area | Status | Main files |
|---|---|---|
| Offline-activity verification with 8 states and owner review | Done (no provider connected) | `src/server/verification.ts`, `db/migrations/0029_*.sql`, `src/app/(app)/safety/view.tsx` |
| Owner verification dashboard | Done | `together-admin/src/server/services/verification.ts`, `together-admin/src/app/api/verification/**`, `together-admin/src/app/(console)/verification/**` |
| Passkeys (WebAuthn) and step-up re-authentication | Done (local mode only, see §8) | `src/server/passkeys.ts`, `src/app/api/auth/passkeys/**`, `src/app/api/auth/passkey-login`, `src/app/api/auth/reauth`, `src/components/passkeys.tsx` |
| ONLINE / OFFLINE / HYBRID communities and meetups | Done | `src/server/groups.ts`, `src/app/api/communities/**`, `src/app/api/events/**`, the community and event pages |
| Country and city dataset (GeoNames, 64,783 cities) | Done | `scripts/import-places.mjs`, `scripts/lib/places.mjs`, `db/places/cities.tsv.gz`, `src/server/places.ts`, `src/app/api/places/cities`, `CityPicker` in `src/components/pickers.tsx` |
| Contact-detail (PII) filter on public text | Done | `src/server/moderation.ts` (`screenPublicContact`), plus 12 API callers |
| Community posts as their own post type | Done | `src/lib/constants.ts`, `src/lib/validation.ts`, `src/app/api/posts/route.ts`, `src/app/(app)/create/editor.tsx`, `src/app/(app)/communities/[slug]/view.tsx` |
| Brand: light-variant colours (violet on mist) | Done | `src/lib/brand-mark.mjs`, `scripts/lib/brand-export.mjs`, 60 regenerated assets in `public/icons/` and `src/app/` |
| Avatar frames 01–20 | **Not done: the files are missing** | see §3 |
| Venue review for community meetups (bug found by e2e) | Done | `src/app/api/admin/events/[id]/route.ts`, `src/app/(app)/admin/events/page.tsx` |

## 3. Frames

**Not done.** `public/assets/shop/avatar-frames/` exists but is **empty**. I checked with `ls -la`: total 0, and none of `frame_01.png` … `frame_20.png` is there. As the brief instructs, nothing was integrated and no placeholder frames were made or shown.

The shop keeps its current items. To finish this:
1. Put the 20 PNG files into that folder.
2. Run a follow-up task to register them as shop items, with a preview and an equip action.

## 4. Screens redesigned

This was polish, not a rebuild. The premium violet/grey system came from the earlier redesign briefs and stayed.

- **New or reworked UI:**
  - **Safety page:** the verification card, with honest "no provider connected" copy and the 8-state status.
  - **Settings:** the "Sign-in & devices" tab now has a passkeys card (add, rename, remove with step-up).
  - **Login:** a "Sign in with a passkey" button.
  - **Community pages:**
    - an activity label (Online / In person / Hybrid, plus the city)
    - a "How we meet" section
    - a "Posts" tab with a "New post" button
  - **Community creation and management:** an activity-type step, the city picker and posting rights.
  - **Event creation and detail:** a public venue kind, age rules and address-privacy notes.
  - **Create editor:** the "Community post" type.
  - **Owner console:** a new Verification screen.
- **Overflow check:** at 320 px width, the dev preview showed no horizontal overflow on:
  - /discover, /communities, /communities/new, /clubs, /events, /events/new, /settings, /shop, /safety, /create

  At 375 px, /home and /chats were checked as well.
- **Not done:** no full visual audit of every screen. I didn't run the screenshot review again for screens this brief didn't change.

## 5. Animations and sounds

- **Already in place before this brief, and checked:**
  - **Reduced motion:** `prefers-reduced-motion` plus an in-app `data-motion="reduced"` switch (`src/app/globals.css`).
  - **The sound system** (`src/lib/sound.ts`):
    - Kenney *Interface Sounds* under the CC0 licence; the source and licence are documented in `public/sounds/SOURCES.md`
    - per-category on/off settings
    - no sound plays until the first user interaction (`unlockSound`)
    - a 240 ms throttle
- **Added in this brief:** the `community` sound plays when someone joins a community.
- **Not done:**
  - No new sound assets.
  - No new animation work beyond the existing motion system.

## 6. Identity verification

**The rules:**
- **Registration** asks only for date of birth.
- **No check needed:** online communities, teams and online events.
- **Check needed:** in-person activities. This covers both creating an in-person community meetup and joining one. It applies to organisers and attendees.

**The 8 states** are computed only on the server, in `offlineState()`:
- `NOT_VERIFIED`, `PENDING`, `PROVIDER_VERIFIED`, `ADMIN_REVIEW`, `APPROVED_FOR_OFFLINE`, `REJECTED`, `EXPIRED`, `REVOKED`.

Only `APPROVED_FOR_OFFLINE` unlocks in-person activities. Members have no write path to it: e2e measured `PATCH /api/verification` returning 405.

**Provider integration** (`VERIFICATION_PROVIDER=generic`):
- The provider runs its own hosted flow.
- Its callback is signed with HMAC-SHA256 and time-limited to 5 minutes.
- TOGETHER stores only:
  - the outcome
  - an age band
  - an expiry
  - review reasons

  It never stores document images, document numbers, selfies, biometrics or the provider's birth date. The schema has no column for any of these.

**Current state:** no provider is configured, so in-person community meetups can't be created or joined. The UI says so plainly, and no badge claims a check that never happened.

**Minors:**
- In-person meetups are either 18+ or teens-only, never both.
- An 18+ community's meetups are always 18+.
- Teen in-person meetups also need:
  - `TEEN_OFFLINE_MEETUPS=enabled`, which is off by default
  - a verified adult supervisor
  - a guardian consent scope (`guardian_offline_consent_at`)

**Club events:** their existing optional "verified participants only" setting is unchanged. It now also needs owner approval.

**Configuration:** the settings are documented, with empty values, in `.env.example`.

## 7. Owner approval

The owner console has a new **Verification** screen with these queues:
- pending (provider-verified and waiting)
- approved
- rejected
- all

It also has search and a history for each member.

**Decisions:**
- **approve:** only for a current, provider-verified result
- **reject**
- **ask to retry**
- **revoke:** only for an approved member

**Rules:**
- Every decision needs a reason.
- Each decision is recorded in four places:
  - a `verification_events` row
  - a member notification
  - an app `audit_log` entry
  - the owner console's immutable `owner_admin.audit_log`
- Stale decisions are refused with 409.
- Access is owner-only, the owner session is CSRF-protected, and decisions are rate-limited (60).

The new admin test file `together-admin/tests/verification.mjs` covers these rules (see §13).

## 8. Passkeys

**Built on** `@simplewebauthn/server` 13.3.3 and `@simplewebauthn/browser` 13.3.0. `npm audit --omit=dev` found 0 vulnerabilities.

**Registration:**
- user verification is required
- attestation is `none`
- discoverable credentials are preferred
- at most 10 passkeys per account

**Challenges:**
- single-use
- expire after 5 minutes
- tied to a purpose (register / login / reauth)

**What is stored:** only the credential ID, the public key, the algorithm, the sign counter, transports, a name and the backed-up flag. **No biometric data reaches TOGETHER**: the e2e suite checks the column names.

**Sign-in:**
- The password login is unchanged.
- Passkey sign-in checks for banned and deleted accounts and creates a normal session.
- A security notice and e-mail go out when a passkey is added or removed, or used to sign in.

**Step-up:** removing a passkey needs a fresh re-authentication (password or passkey) within the last 10 minutes.

**Limits:**
- **Not available in Firebase-auth mode,** because sessions there come from Firebase. The UI hides passkeys and the API reports `available: false`.
- **Not tested on real devices:** Face ID, Touch ID, Windows Hello and phone/security-key authenticators were not tried. e2e used a software P-256 authenticator.
- **The relying-party ID comes from `APP_URL`.** A wrong `APP_URL` in production breaks passkeys.

## 9. Communities

- **Activity type:** each community is `online` (the default), `offline` or `hybrid`. It also has a language, a place (country plus a city from the dataset) and a schedule. Migration 0029 moved communities that already met in person to `hybrid`.
- **Online-only communities** can't plan in-person meetups.
- **Meetups** need a public venue kind (café, library, sports ground …).
- **Address privacy:**
  - The exact address is reviewed by staff first.
  - After approval it is shown **only to organisers, registered attendees, the supervisor and staff**. It is hidden from lists, calendars of non-participants and profiles.
  - A club's official venue (its business address) stays public.
  - An approved *custom* club venue is now participant-only too.
- **Community posts** are a new `community_post` type:
  - only active members can post, and the community must be active
  - a `post_policy` of `moderators` limits posting to the owner and moderators
  - the community's privacy decides visibility
  - the post-quota check now runs after permission checks, so a refusal returns 403, not 402
- **Bug fixed during testing:** staff couldn't approve the address of an in-person community meetup. Both the API guard and the staff UI said "community events never publish addresses". Without the fix, approved attendees would never have seen the venue.

## 10. Locations

- **Data:** GeoNames `cities15000`-style data, 64,783 cities, attribution kept (`db/places/README.md`). It loads with `npm run db:migrate` / `scripts/import-places.mjs`.
- **Search:**
  - accent- and case-insensitive (for example, "Munchen" finds München)
  - scoped to one country
- **No free-text cities:** the server checks that a `cityId` belongs to the chosen country. A free-text or unknown city returns 400, as measured. The old text columns remain for display and old rows.
- **Privacy:**
  - Home addresses are never sent to a geocoder.
  - The search is local and needs no external service.

## 11. Chat security

- **Chats:** the existing server-side contact filter is unchanged. Intro and minor chats hold contact details back, give a reason and offer an appeal.
- **Public text (new):** posts, comments, descriptions, bios, applications, community and event text, and onboarding text are screened on the server.
  - Phone numbers, disguised e-mails, handles and addresses are blocked with `422 contact_info`, and the blocked text is not stored.
  - Thresholds: 0.5 for minors, 0.75 for adults.
  - The decision is logged without the text. A dispute goes through the existing appeal flow.
  - Bypass attempts, or 3 blocks in 24 hours, record a `contact_sharing` violation.
- **Exceptions:**
  - The event venue/address field.
  - A club's business profile, which shows legitimate business contacts.
- **Logs:** I checked the server modules for message bodies with `grep`. The only `console.error` added in this brief logs a mail error message, not content.
- **False positives** are possible, so every block can be appealed.

## 12. Security checks

| Check | Result |
|---|---|
| DB exposure | `netstat`: port 54329 listens on `127.0.0.1` only |
| CSRF | Origin + `Sec-Fetch-Site` check on every state-changing API call (`src/server/api.ts`); owner console uses CSRF tokens (covered by admin tests) |
| Framing | CSP `frame-ancestors 'none'` confirmed in the browser: an iframe load was blocked |
| IDOR | e2e: another member renaming or removing someone's passkey → 404; non-members posting in communities → 403; members changing community type → 403 |
| Verification forgery | e2e: forged or unsigned webhook refused; no member write path (405) |
| Passkey replay / forged challenge | e2e: replay → 400, forged challenge → 400, unknown key → 401 |
| Step-up | e2e: removal without re-auth → 401 `reauth_required`; wrong password → 401 |
| Dependencies | `npm audit --omit=dev`: 0 vulnerabilities (after adding SimpleWebAuthn) |
| Owner console 2FA | present (`together-admin/src/app/api/auth/mfa`, `settings/2fa/*`) |
| Not done | external penetration test, a dedicated SAST/DAST run, CSP report-only monitoring in production. An external pen test is recommended before launch. |

## 13. Tests run (measured on 2026-12-16)

| Command | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` | pass (0 problems; I fixed 8 errors and 1 warning first) |
| `npm run build` | pass ("Compiled successfully") |
| `npm run db:backup` then `npm run db:migrate` | backup `_backup/db-2026-12-16T17-06-13`; 0029 applied; 64,783 cities loaded |
| `npm run test:storage` | 18 passed, 0 failed |
| `npm run test:e2e` | **183 passed, 0 failed** (final run, after the fixes below) |
| `npm run test:ui` | Full run: 80 passed, 5 failed, 20 did not run. 1 failure was a real test regression: the new "Sign in with a passkey" button matched the old `/sign in/` locator, and I made it exact. The other 4 were `ios-webkit` with "Executable doesn't exist" (WebKit not installed). Re-run of `desktop`, `mobile` and `app` (Edge): **81 passed, 1 skipped, 0 failed**. **`ios-webkit`: incomplete.** After WebKit 27.2 (Playwright build 2405) was installed on 2026-12-16, 5 of 24 tests passed (/home, /discover, /friends, /activities, /clubs fit the screen). Then `Playwright.exe` was removed from the install folder (19:27), and the next run failed with "Executable doesn't exist". |
| `together-admin`: `npm run typecheck` | pass |
| `together-admin`: `npm test` | **75 passed, 0 failed** (includes the 2 new verification steps) |

**e2e history during this brief:**
1. **First run: 175 passed, 8 failed.** The tests still expected the old behaviour: an approved custom venue public to everyone, and an "all ages" meetup in an 18+ community being rejected rather than forced to 18+. 5 failures cascaded from those.
2. **Second run: 180 passed, 3 failed.** This run exposed the real venue-approval bug in §9.

**New e2e steps:**
- contact details blocked in public text, with an appeal
- passkeys: register, sign in, replay, step-up, removal, no biometric columns
- community posts and posting policy
- offline meetups: types, cities, verification, age rules, address privacy
- the verified-only events flow with owner review

## 14. Tests not performed

- **Safari/WebKit:** only 5 of the 24 `ios-webkit` tests ran, and all 5 passed. `Playwright.exe` was removed from `%LOCALAPPDATA%\ms-playwright\webkit-2405` during the run (folder changed at 19:27). The only executable left is `WebKitNetworkProcess.exe`, next to 361 other files. This looks like antivirus quarantine, but it was not confirmed: Avast's logs need admin rights. Avast was not changed. Engine tests are also no substitute for a real iPhone/Safari check.
- **Real devices:** Safari/iPhone and iPad, Android Chrome. Passkeys were not tried on real authenticators (Face ID, Touch ID, Windows Hello, security keys).
- **Identity provider:** no provider is connected, so there was no end-to-end run against a real identity provider.
- **Firebase-mode** passkey behaviour (passkeys are disabled there by design).
- **Load or performance testing.** No new performance work was measured beyond the production build.
- **Hosted environment:** no run against Render or the hosted DB.
- **External security testing:** none (see §12).
- **Avast** was left running, as instructed, and was not disabled.

## 15. Missing credentials

- **Identity provider:**
  - `VERIFICATION_PROVIDER`, `VERIFICATION_START_URL`, `VERIFICATION_WEBHOOK_SECRET` and optionally `VERIFICATION_PROVIDER_NAME`
  - plus a contract and DPA with the chosen provider
- **Production `APP_URL`:** the passkey relying-party ID and origin depend on it.
- **Already documented elsewhere** and unchanged by this brief: Stripe, mail and Firebase credentials. None were invented or added.

## 16. Blockers

1. **Avatar frames:** the 20 PNG files are missing (§3).
2. **No identity provider:** in-person activities stay closed until one is connected and its callback format is mapped to `/api/verification/webhook`.
3. **Teen in-person meetups:** off (`TEEN_OFFLINE_MEETUPS`) until the legal review is done.
4. **Real-device tests:** passkeys and Safari have not been verified on real devices.

## 17. Legal and professional review needed

- **GDPR and data protection:**
  - a DPIA for identity verification and the trust and safety processing
  - a DPA with the verification provider
  - retention periods for verification outcomes and `contact_filter_events`
  - updates to the privacy policy (passkeys, verification outcome storage, the city dataset)
- **Age verification and minors:**
  - whether date-of-birth self-declaration is enough online
  - the guardian-consent wording and scope for in-person activities
  - supervisor requirements for teen meetups
  - youth-protection law in each country the app runs in
- **Venue and meetup safety:**
  - staff review criteria for venues
  - liability wording for in-person meetups
- **Automated moderation:** the contact filter makes automated decisions (Art. 22 GDPR / DSA transparency). Appeals exist; the wording and the statement of reasons need legal review.
- **Licences:**
  - GeoNames (CC BY 4.0) attribution in the app
  - Kenney sounds (CC0)
- **Security:** an external penetration test before a public launch.

---

## Changed files

- **App, server:**
  - `src/server/verification.ts`, `passkeys.ts` (new), `places.ts` (new), `moderation.ts`, `groups.ts`, `platform.ts`
- **App, API:**
  - `src/app/api/auth/passkeys/route.ts` (new), `auth/passkeys/[id]/route.ts` (new), `auth/passkey-login/route.ts` (new), `auth/reauth/route.ts` (new)
  - `places/cities/route.ts` (new)
  - `communities/route.ts`, `communities/[slug]/route.ts`
  - `events/route.ts`, `events/[id]/route.ts`, `events/[id]/register/route.ts`
  - `posts/route.ts`, `posts/[id]/route.ts`, `posts/[id]/comments/route.ts`, `posts/[id]/applications/route.ts`
  - `clubs/route.ts`, `clubs/[slug]/join/route.ts`, `clubs/[slug]/photos/route.ts`
  - `onboarding/route.ts`, `profile/me/route.ts`
  - `admin/events/[id]/route.ts`
- **App, UI:**
  - `src/components/passkeys.tsx` (new), `pickers.tsx`, `groups.tsx`, `ui/core.tsx`, `post/post-card.tsx` (net unchanged)
  - Pages under `src/app/`:
    - `(app)/safety/view.tsx`, `(app)/settings/view.tsx`, `(app)/notifications/page.tsx`
    - `(app)/create/editor.tsx`
    - `(app)/communities/new/page.tsx`, `(app)/communities/[slug]/view.tsx`, `(app)/communities/[slug]/manage.tsx`
    - `(app)/events/new/form.tsx`, `(app)/events/[id]/view.tsx`
    - `(app)/clubs/apply/page.tsx`, `(app)/profile/edit/page.tsx`, `(app)/admin/events/page.tsx`
    - `(auth)/login/form.tsx`, `onboarding/flow.tsx`
- **Shared:** `src/lib/constants.ts`, `validation.ts`, `types.ts`, `brand-mark.mjs`
- **DB and scripts:**
  - `db/migrations/0029_offline_safety_passkeys_places.sql` (new), `db/places/cities.tsv.gz` (new), `db/places/README.md` (new)
  - `scripts/import-places.mjs` (new), `scripts/lib/places.mjs` (new), `scripts/lib/database.mjs`, `scripts/lib/brand-export.mjs`
- **Owner console:**
  - `together-admin/src/server/services/verification.ts` (new)
  - `together-admin/src/app/api/verification/route.ts` (new), `[userId]/route.ts` (new)
  - `together-admin/src/app/(console)/verification/page.tsx` + `view.tsx` (new)
  - `together-admin/src/components/shell.tsx`
- **Tests:**
  - `tests/e2e.mjs`, `tests/ui/helpers.mjs`, `tests/ui/journey.spec.mjs`, `tests/ui/public.spec.mjs`
  - `together-admin/tests/verification.mjs` (new), `together-admin/tests/admin.test.mjs`
- **Config:** `package.json` / `package-lock.json` (SimpleWebAuthn), `.env.example` (empty verification settings)
- **Generated:** the brand icons in `public/icons/*` and `src/app/icon.svg`, `apple-icon.png`, `favicon.ico`

## Backups

- **Database:**
  - `_backup/db-2026-12-16T16-35-49`
  - `_backup/db-2026-12-16T17-06-13`, taken right before migration 0029
- **Files changed in this brief:** `_backup/master-completion-2026-12-16/`
  - `package.json`, `package-lock.json`, `.env.example`
  - brand scripts and icons
  - `verification.ts`
  - `e2e.mjs` (three versions)
  - `admin.test.mjs`, `public.spec.mjs`
  - the admin events route and page
  - the copies from earlier briefs

## Environment incident (2026-12-16 19:24)

The `node_modules` folder was found damaged:
- all 270 packages were missing their `package.json`
- `.bin` was empty
- npm's internal lockfile was gone

The embedded database could not start. I measured the damage but could not determine the cause. I restored the folder with `npm ci --prefer-offline`: 546 packages, taken exactly from `package-lock.json`, which was backed up first as `package-lock.pre-ci.json`.

npm 11 skipped three install scripts:
- **`@embedded-postgres/windows-x64`:** I read this one. It only re-creates symlinks, and its list is empty on Windows.
- **`@firebase/util` and `protobufjs`:** not needed for local mode.

After the restore, typecheck passed and the DB started on 127.0.0.1:54329.

**It happened again on 2026-12-17 between 16:30 and 16:37.** Every file directly inside each package folder of `04_APP/node_modules` was deleted, while files in subfolders stayed, and the database stopped.

What was ruled out:
- no npm or node process was running at the time
- `desktop/node_modules` was untouched
- the project's scripts don't delete these files
- the folder isn't redirected to OneDrive, and its files carry no OneDrive placeholder attributes

The cause is still unknown. I repaired the folder again with `npm ci` and restarted the DB. A read-only watcher (`data/logs/node-modules-watch.log`) records the time and the process list if it happens again.

**Follow-up (2026-12-17, during the TOGETHER 2.0 work): likely cause and fix.** The launcher, `scripts/start.mjs`, ran `npm ci` whenever its dependency stamp (`node_modules/.together-deps`) didn't match `package-lock.json`. That check didn't look at whether TOGETHER was already running. `npm ci` deletes `node_modules` first. On Windows the files of a running database or server are locked, so the delete stops half-way and leaves exactly the pattern above. A second launcher window started at the same time would do the same to the first one's install.

This fits what was found, but it wasn't caught in the act, so it remains the *likely* cause, not a confirmed one. The launcher now guards against it:
- It refuses to install while the DB port (54329) or the app port is open, and says which TOGETHER window to close.
- It takes `04_APP/.deps-install.lock`, so only one window installs at a time. A stale lock left by a dead process is cleared.

After the change, `scripts/start.mjs` passes eslint, and the stamp matched the sha256 of `package-lock.json`. The watcher stays in place.
