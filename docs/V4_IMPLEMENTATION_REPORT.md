# TOGETHER V4 implementation report

Implementation date: 13 December 2026. Scope: the approved Shared Line icon, member application, existing independent owner console, motion, sound, installation and compatible dependency updates. No production deployment or store publication was performed.

## 1. Existing implementation

The dashboard the user identified as Claude's work already existed. Its overview, user administration, moderation actions and appeals, financial services, subscriptions, analytics, releases, platform controls, health, security and owner settings were preserved and improved. The working tree contained prior uncommitted changes, so individual source authorship cannot be verified. The baseline inspection and feature-by-feature comparison are in `V4_IMPLEMENTATION_CHECKLIST.md`.

## 2. Preservation

Existing member routes, API contracts, PostgreSQL transactions/RLS, Firebase identity checks, hosted Neon-compatible connections, guardian/safety rules and subscription prices remain intact. The main and owner applications remain separate. Existing owner MFA, password step-up, session expiry/revocation, CSRF/origin protection, rate/IP limits and hash-chained audit records remain enforced. Backups were taken in `_backup/v4-approved-friends` before V4 edits; the earlier redesign backup also remains available.

## 3. Product redesign

The member app now uses warm ivory, charcoal and coral with restrained lavender accents, self-hosted Inter/Inter Tight, clearer page introductions and differentiated surfaces. The landing has a photographic composition and prominent installation action; authentication uses a split introduction/form composition. Feed welcome/composer/cards, dashboard metrics, discovery, profile, chat, settings, notifications and shared empty states/navigation/overlays have consistent spacing, hierarchy and feedback. Communities, clubs, activity and event flows retain their actual data and benefit from the shared controls and responsive shell. No activity or revenue was fabricated for production views.

The independent console has a denser charcoal/lavender and ivory expression, improved overview/financial hierarchy, responsive controls, table scrollers, mobile navigation and readable chart series. A 375px moderation-tab overflow found during QA was corrected.

## 4. New functionality

- Owner report queue with target previews, filters, review/resolve/dismiss decisions and required reasons. Decisions lock the current report, reject already-closed work, close related open reports on resolution/dismissal, notify reporters and append both owner and platform audits.
- Owner notification center derived from real outstanding reports/appeals, recent application/security events, failed jobs and draft releases. It links to the existing workspaces and does not invent read-state records.
- Community creation/current membership-join series and clearly labelled paid-plan adoption/Stripe conversion metrics. Retained membership counts are not described as an immutable history; admin grants are excluded from Stripe conversion.
- Calendar month/year financial selection within the existing maximum date range, preserving currency separation and explicit source/fallback labels.
- Shared sound system, persistent controls and platform-aware installation action.

## 5. Approved brand identity

The user's final approved three-person Shared Line image is the canonical raster at `public/brand/icon-master.png`. It has an ivory pair, coral central figure and charcoal foundation. The scalable companion retains the connected shoulders and curved base; it is used for navigation and monochrome/masked assets.

`scripts/gen-icons.mjs` exports favicon/app SVG, Apple touch icon, all existing selectable icon variants, PWA 192/512 and maskable assets, independent-console icon, Android foreground and desktop icon. Branding was also updated in metadata/social imagery, offline/loading and desktop surfaces. Existing stored icon-variant keys remain compatible. `scripts/preview-brand.mjs` renders a 16/32/64/128px and monochrome inspection sheet. The approved group remains recognizable at 32px and above; the 16px favicon necessarily loses fine shoulder spacing.

## 6. Motion

Shared entry/reveal timing, navigation markers, press/hover states, modal/toast transitions, feed/reaction feedback, chat/discovery/profile animation and console chart entrances remain integrated with actual interactions. The onboarding progress now uses transform scaling instead of animated width. Reduced motion always honors the OS setting, even when the member selects full animation; parallax and smooth scrolling stop and CSS effects become effectively immediate. There is no new perpetual decorative animation. 60 FPS remains a design target, not a guarantee for every device.

## 7. Sound sources and behavior

Twelve short samples come from [Kenney Interface Sounds 1.0](https://kenney.nl/assets/interface-sounds), licensed CC0, downloaded from the publisher and converted from Ogg to mono 22050 Hz PCM WAV. Full original license and per-event sample mapping are included in `public/sounds/LICENSE.txt` and `SOURCES.md`; settings credits Kenney. No AI-generated audio was substituted.

Cues cover send/receive, notifications, discovery/matches, friendship, community/invitations, reactions, success/error and calls. A trusted interaction must unlock playback. Playback is throttled, failures are caught, master volume defaults to 30% with a 55% gain cap, and muted conversation/notification delivery settings are respected. Settings provide master, volume, notification, interaction and per-category controls plus explicit previews; preferences persist on the device. Changing preferences stops current samples, including changes in another tab. Live voice-call audio remains separate from interface sounds.

## 8. Themes

Dark is the first-use member default; Dark, Light and System preferences persist and are applied before paint. Existing accent/density preferences survive. For compatibility, the old stored accent key `blue` now maps to the TOGETHER coral default. The separate console retains its own Dark/Light preference. Theme tokens and component contracts are documented in `DESIGN_SYSTEM.md`.

## 9. Installation and distribution

Download TOGETHER is prominent on the landing. It selects a verified compatible native release when one exists, otherwise uses a captured browser installation prompt or the real platform-specific `/download` guide. Already-installed web apps receive an Open TOGETHER action. Ambiguous desktop architecture does not silently select the wrong installer. Native assets are only advertised through the existing verified release checks; there are no invented App Store/Google Play links.

A Windows QA unpacked build with the approved icon was created at `desktop/dist/win-unpacked` and tested. It targets the local QA server and is not a distributable production release. The Android source asset was updated; a fresh Android compile/device installation is not claimed because an Android SDK was not available. macOS/Linux builds require their target environment. No native iOS project exists; iPhone installation uses the Safari home-screen guide. Production native distribution still needs a public HTTPS backend, signing/notarization as applicable and release verification.

## 10. Owner console architecture

`together-admin` remains an independent Next.js application with its own routes, layouts, styles, assets, configuration, environment, startup and build. It shares installed package versions with the parent project, not the member UI. Its server-only data layer accesses public feature data and restricted `owner_admin` tables. Browser clients never receive database credentials. New APIs use the existing `ownerRoute` boundary.

## 11. Two-click owner access

The main Admin entry opens `/admin/access`; Open dashboard reserves a new tab during the click, calls the audited server-authorized launcher and navigates to the validated independent origin. Its opener is detached. Blocked popups receive an explicit safe link. Role, account status and origin are checked server-side again; a member admin session does not become an owner session. The console still requires its own login/MFA.

## 12. Security

New administrative writes inherit CSRF/origin checks, input validation, rate limiting, private responses and independent owner authentication. Reports require a reason and use transactional state checks/audits; this prevents duplicate decisions. Launching the console remains audited and cannot accept arbitrary destinations. Desktop security fuses, context isolation and external-link restrictions were verified after rebuilding. No secrets or production records were copied into review artifacts.

## 13. Dependencies

Compatible locked updates: Next.js and eslint-config-next 16.5.0 → 16.5.1; Motion 15.0.1 → 15.0.2; lucide-react 1.88.0 → 1.91.0; postgres 3.4.10 → 3.4.11; Stripe 23.2.0 → 23.3.0; @types/node 22.20.7 → 22.20.8. Both applications use the shared updated lockfile. Desktop already uses Electron 45.7.0/electron-builder 26.18.1; its lockfile did not need an artificial change. Final npm audits reported zero known vulnerabilities in both dependency trees.

Major migrations were deliberately deferred: TypeScript 6/7 changes compiler defaults and the native compiler/programmatic API; PostgreSQL client 4 changes a foundational data dependency; newer Node types exceed the established Node 22 console baseline; embedded PostgreSQL 19 is prerelease. ESLint 10 needs its own plugin/config compatibility migration; the retained ESLint 9 now emits an upstream end-of-support warning. These are documented limits, not claims that all packages are at their latest major. See [TypeScript 6 changes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html) and [TypeScript 7 release](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/).

Next.js has announced a security release for **15 December 2026**, after this implementation date. Version 16.5.1 is not claimed to contain that unpublished patch. Recheck and apply the 16.5.x security update before production rollout once available. [Official advance notice](https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026).

## 14. Validation

Earlier V1 evidence in `PREMIUM_REDESIGN_REPORT.md` is historical and not substituted for the V4 results below. Failed selectors were corrected against the actual accessible labels; the affected tests were rerun, rather than hiding earlier failures.

| Check | V4 evidence |
| --- | --- |
| Main API integration | 155 passed, zero failed (`test-results/v4-main-api.log`) |
| Owner API/security | 60 passed, zero failed, including failed-job alert recovery (`test-results/v4-admin-api-final.log`) |
| Unit/policy/security suites | 29 top-level tests passed (`test-results/v4-final-unit.log`), including nested existing safety/assistant/storage checks |
| Owner browser | 9 passed (`test-results/v4-admin-ui.log`), including 11 routes at 375/390/768/1024/1440px |
| Windows build and Electron | Unpacked build passed; 3 desktop tests passed, including packaged launch/security (`test-results/v4-desktop-ui.log`) |
| Main browser | 64 passed in the full 65-scenario run; sound selector corrected and both V4 scenarios passed on rerun (`v4-main-ui.log`, `v4-controls-ui.log`). All 65 scenarios covered. Desktop, 375px Chromium and 390px WebKit; additional layout sweeps at 768/1024/1440px. |
| Production sound/install/System theme | All 9 scenarios passed across desktop, Android-sized Chromium and iPhone-sized WebKit (`v4-production-controls.log`: 6 Chromium passes; `v4-production-webkit.log`: 3 WebKit passes). Install-event and media-play calls are controlled test doubles, not an actual OS installation or an audible listening test. |
| Firebase emulator | 8 passed: registration/linking, verification, device login, logout, guardian authorization, password-reset invalidation, provider revocation and deletion (`test-results/v4-firebase-auth.log`) |
| Main/owner production builds and types | Both builds and both independent TypeScript checks passed (`v4-final-build.log`, `v4-final-admin-build.log`, `v4-final-types.log`, `v4-final-admin-types.log`) |
| ESLint | Passed with zero errors/warnings (`test-results/v4-final-lint.log`) |
| Dependency audits | Zero known vulnerabilities in main and desktop trees |
| Motion/performance smoke | Warm mobile discovery scroll: 119 frame intervals, median 16.7ms, p95 16.8ms, zero intervals over 34ms; 390px content/viewport, no horizontal overflow (`docs/screenshots/v4/performance-smoke.json`). Headless Edge against a local development server; not a production benchmark. |

QA uses isolated test databases/accounts and local outbox/emulator/provider fixtures. Real Stripe settlement, microphone conversations between physical devices, OS installation prompts and production Neon connectivity are not proven by these local tests. Screenshots in `docs/screenshots/v4` are test-account views; console financial values are test fixtures, not claimed business revenue.

The resumed workspace had incomplete installed packages; `npm ci` restored the existing lockfile successfully. A later WebKit cache extraction failed with EPERM in the desktop app's redirected local cache. Installing the same official browser into the ignored `test-results/browsers` folder succeeded, and the final WebKit checks passed using `PLAYWRIGHT_BROWSERS_PATH`. No system security controls were changed. Temporary QA servers were stopped after verification.

Review images: `screenshots/v4/landing-desktop.png`, `feed-desktop.png`, `feed-dark.png`, `feed-mobile.png`, `dashboard-desktop.png`, `sounds-desktop.png`, `admin-overview-dark.png`, `admin-overview-light.png` and `icon-size-check.png`.

## 15. Remaining release limits

No production deployment was requested or performed. Native production signing/distribution, physical Android/iPhone installation, macOS/Linux packaging and a real-device motion/audio pass remain release-environment work. Browser policies can suppress background sound. The upcoming Next.js patch and deferred tooling migrations are described above. No fresh native Android build is claimed.
