# TOGETHER premium redesign · delivery report

Completed locally on 13 December 2026. Implemented directly in the existing Next.js member application and separate `together-admin` application. No new project, production deployment, database migration or production dependency was introduced for this redesign.

## 1. What was redesigned

The **Common ground** visual system uses warm ivory and deep graphite surfaces, crisp blue actions, a mint secondary accent, editorial typography, generous card spacing and restrained shadows. Both applications retain light and dark themes. Member accent, density and accessibility preferences remain available.

| Area | Result |
| --- | --- |
| Landing | New editorial headline, photographic collage using existing assets, brand strip and dedicated product-preview section. Existing feature, pricing, safety, FAQ and download content retained. |
| Authentication | More focused form card, stronger heading hierarchy and updated photographic framing. Existing registration, password and verification behavior retained. |
| Navigation | Solid full-height desktop rail, grouped destinations, clearer selected state, preserved collapse/search/account controls and touch navigation. Authorized Admin entry added. |
| Feed and posts | New welcome hierarchy, refined composer, animated underlined tabs, larger solid post cards, consistent actions and empty states. Comments retain their working interactions and inherit shared typography/controls. |
| Discovery, friends, activities, clubs, communities and events | Updated shared photographic section bands, page headers, surfaces, controls and navigation. Existing browsing, team applications, memberships, events, channel and voice features retained. |
| Profiles and dashboard | Larger profile cover, improved profile card/avatar treatment and reusable dashboard introduction. Real account counts and actions retained. |
| Messaging | Updated conversation workspace and list surfaces, shared controls and mobile Admin shortcut. Existing messaging, calls and safety flows retained. |
| Notifications and settings | Defined notification list, entrance feedback, page introductions and focused settings panels. Existing preferences and account operations retained. |
| Owner console | Redesigned sign-in, sidebar, overview, metric cards, charts, tables, filters, badges, user panels, timelines, menus, dialogs and toasts. Applies across users, moderation, payments, subscriptions, analytics, releases, platform, security and settings. |
| Admin usability | Persistent desktop sidebar collapse, keyboard-accessible quick navigation with Ctrl/Cmd K, mobile drawer with focus containment, Escape and scroll lock, plus clear overview shortcuts. |

The shared component approach updates secondary pages without duplicating their business logic. This is a visual and interaction redesign of the existing product, including its existing data-driven charts and flows. It does not replace each feature implementation with a separate new component.

The console still reads actual database and provider results. There are no new production mock statistics. The screenshots contain **isolated QA fixtures**; their account names, counts and financial values are test data, not platform performance claims.

## 2. Motion and interaction

- Root-level Motion policy covers public, authentication and member screens. The OS reduced-motion preference always wins, including when a member previously selected full motion.
- Existing route entry, reveal, hover, button press, menu, profile and feed interactions are integrated with the new surfaces and shared timings.
- Feed tabs and console navigation use animated selected markers.
- Loading skeletons use a translating highlight instead of repeatedly changing background position.
- Notification rows and console metrics use short entrance animations; chart lines and areas fade in.
- Console dialogs and toasts have enter/exit animation. Dialogs render through a portal to avoid clipping by transformed page containers.
- The mobile console sidebar slides in, traps focus and becomes inert when hidden.
- Landing decoration has a one-time entrance. Existing photographic parallax remains subtle and stops under reduced motion. The existing animated product preview pauses when hidden/offscreen and respects reduced motion.

Transform and opacity are preferred. 60 FPS is the design target; physical-device frame-rate profiling was not performed. The reusable tokens, component rules and timing guidance are in [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

## 3. Two-click Admin Dashboard access

1. An authenticated, **active main-app administrator** selects **Admin** in the desktop navigation/account menu or the labelled shield shortcut on mobile. This opens `/admin/access`.
2. They select **Open Admin Dashboard**. The browser POSTs to `/api/admin/console`; the server checks authorization again, records the open and returns the configured destination. The browser navigates to the separate console without adding credentials or session tokens to the URL.

The independent owner authentication is preserved. An existing valid owner session opens the console directly. Otherwise, the console requires the existing owner credentials and MFA as configured/required. Two-click navigation does not bypass owner sign-in. Main-app moderator accounts retain the existing **Moderation** destination and do not receive the new Admin launcher.

For hosting, set `ADMIN_DASHBOARD_URL` on the **main app** to the console's separate HTTPS origin, for example `https://admin.your-domain.example`. It must have no credentials, path, query or fragment and must differ from the main origin. The console keeps its existing `ADMIN_URL` and owner security configuration. In local development only, a loopback main app defaults to `http://127.0.0.1:3100/`. If hosting lacks a valid configured destination, the launcher explains the missing setup and disables opening.

## 4. Security and reliability

The new launcher page checks the session and active administrator role on the server. Its POST endpoint uses the existing admin API wrapper, repeats the active-status check, requires the main application's exact Origin and accepts no client-provided destination. Responses are private/no-store. Successful opens write `admin.console.open` to the existing audit log; only the destination origin is recorded. Navigation suppresses the referrer.

The separate console continues to enforce owner-only access, hashed opaque sessions, expiry/revocation, CSRF, same-origin checks, MFA, rate limits, production IP restrictions and its existing audit trail. Main-app membership is not converted into an owner session. Firebase identity handling, PostgreSQL schemas, RLS and existing backend feature APIs were not changed by this redesign.

Additional fixes found during validation:

- Registered custom text-size tokens with Tailwind Merge. Previously `text-callout` could remove `text-white`, producing incorrect primary-button label colors.
- Made console refresh failures show the existing error feedback instead of leaving an unhandled rejection.
- Stabilized modal close callbacks so typing does not continually reset focus; added portal rendering and description association.
- Corrected the console test harness's escaping of generated password hashes through Next.js environment expansion. This changes test setup, not owner credentials or authentication behavior.
- Prevented dynamic shared-env reading from tracing the entire project. Added explicit local env-file exclusions to admin build traces. The final build's **46 server trace files contained no env files**. Runtime environment loading remains available; host secrets must still be supplied through the deployment environment.

No real environment files, passwords, Firebase configuration or Neon connection settings were changed. Source backups were taken before implementation in `../_backup/premium-redesign-20261212/`. The workspace already contained unrelated uncommitted changes; they were retained and are not claimed as redesign work.

## 5. Changed files

Source changes below were compared against the pre-redesign source backup, rather than treating every existing Git modification as part of this task.

**Member application — modified:**

```text
src/app/globals.css
src/app/layout.tsx
src/app/page.tsx
src/app/(app)/chats/layout.tsx
src/app/(app)/dashboard/view.tsx
src/app/(app)/home/tabs.tsx
src/app/(app)/home/view.tsx
src/app/(app)/notifications/page.tsx
src/app/(app)/settings/view.tsx
src/app/(app)/u/[nickname]/view.tsx
src/components/auth-frame.tsx
src/components/chat/list.tsx
src/components/landing/preview.tsx
src/components/motion.tsx
src/components/post/post-card.tsx
src/components/providers.tsx
src/components/shell.tsx
src/components/ui/core.tsx
src/lib/cn.ts
```

**Member application — added:**

```text
src/app/premium.css
src/app/(app)/admin/access/page.tsx
src/app/api/admin/console/route.ts
src/components/admin-launch-button.tsx
src/components/landing/mosaic.tsx
src/components/motion-policy.tsx
src/components/page-intro.tsx
src/server/admin-console.ts
src/server/admin-destination.mjs
src/server/admin-destination.d.mts
```

**Separate console — modified or added:**

```text
together-admin/next.config.ts
together-admin/src/app/layout.tsx
together-admin/src/app/login/page.tsx
together-admin/src/app/(console)/overview-view.tsx
together-admin/src/components/page-tools.tsx
together-admin/src/components/shell.tsx
together-admin/src/components/ui.tsx
together-admin/src/server/env.ts
together-admin/src/styles/premium.css                         (new)
together-admin/tests/harness.mjs
together-admin/tests/ui/admin.spec.mjs
```

**Configuration, tests and documentation:**

```text
.env.example                                               (launcher variable documented)
tests/admin-destination.test.mjs                            (new)
tests/design-tokens.test.mjs                                (new)
tests/redesign-server.mjs                                   (new)
tests/ui/redesign.spec.mjs                                  (new)
tests/capture-premium.mjs                                   (new)
docs/PREMIUM_REDESIGN_PLAN.md                               (new)
docs/DESIGN_SYSTEM.md                                       (new)
docs/PREMIUM_REDESIGN_REPORT.md                             (new)
docs/screenshots/premium/*.png                              (16 QA captures)
```

## 6. Verification performed

Final verification used local databases and test providers. The main API/browser run used `together_redesign_test`; the console used its existing isolated harness. Firebase ran against Google's local Auth Emulator with the `demo-together` project and a separate temporary PostgreSQL cluster. Real payments, emails, deployments and production account changes were not part of these checks.

| Check | Result |
| --- | --- |
| Main production build and TypeScript | Passed |
| Console production build and TypeScript | Passed, final build without the tracing warning |
| Repository ESLint | Passed |
| Main API regression suite | **155 passed, 0 failed** |
| Console API/security suite | **58 passed, 0 failed** |
| Main Playwright suite | **63 passed** across desktop Edge, mobile Edge and iPhone-sized WebKit |
| Console Playwright suite | **9 passed** |
| Dedicated launcher click/role check | **1 passed** after adding desktop/mobile captures and testing the actual second-click navigation |
| Firebase integration | **8 passed**: linked registration, verification, second-device login/wrong password, logout, guardian consent, reset invalidation, provider revocation, deletion |
| Unit/config/security scripts | Node runner **27 passed**; includes destination validation and typography regression tests, hosted config, redaction and release guards. Included standalone suites also report assistant **61**, safety detection **69**, S3 **18**, all passing. These nested counts are not added to the runner count. |
| Admin production tracing | **46 trace files inspected; no env files included** |
| Visual review | Landing, authentication, feed, discovery, profile, settings, launcher and console captures inspected in light/dark and mobile layouts |

Responsive checks covered **375, 390, 768, 1024 and 1440px**. The new tests exercise public screens in both themes, core member routes, overlays, reduced-motion override, all ten console sections, navigation collapse/search/drawer, unauthorized access, moderators, active admins, suspension, role revocation, missing/forged Origin and audit creation. The second-click test intercepts the external destination only inside the browser test; the console's independent authentication is verified by its own API and UI suites.

Existing feature regressions include sign-up/onboarding, discovery/search, team application and acceptance, feeds/comments, community membership/channels/voice signaling, messaging, clubs/events, billing webhook handling, privacy/export/deletion, moderation, guardian consent and safety behavior. Browser checks do not constitute a physical-device camera/microphone call test.

Logs are saved locally under `test-results/premium-*.log` (Git-ignored). To repeat the main UI/security run, start `node tests/redesign-server.mjs`, then set `UI_BASE_URL=http://127.0.0.1:3198` and `REDESIGN_QA=1` before running Playwright. For the main API run, also set `BASE_URL=http://127.0.0.1:3198` and `DB_NAME=together_redesign_test`. Do not point these fixture-creating tests at production. Console checks use `npm run test:admin` and `npm run test:admin-ui`; do not run those two harnesses concurrently.

### Selected screenshots

These were QA captures, not live production statistics. They showed an older
version and are not in the repository. The UI tests write fresh captures to
`docs/screenshots/premium/`, which is git-ignored:
`landing-desktop.png`, `feed-dark.png`, `admin-overview-light.png` and
`admin-launcher-desktop.png`.

## 7. Remaining setup and limits

The implemented redesign and listed local checks are complete. No known failing check remains from this work.

- The changes have **not been deployed or published**. The hosting environment still needs the main app's `ADMIN_DASHBOARD_URL` pointing to the existing separately hosted console. Its existing owner/MFA/HTTPS requirements remain in force.
- Hosted Neon/Firebase, real Stripe/Render/GitHub integrations and external delivery were not exercised against production. Their implementation and configuration were preserved; local/emulated regression evidence is recorded above.
- Responsive emulation includes WebKit at iPhone dimensions, but physical iPhone/tablet testing, screen-reader certification and measured 60 FPS profiling remain outside this local verification.
- Screenshots intentionally show development/test state where applicable. No test accounts or fabricated financial values were added to production.

The code remains in the current working tree for review; no commit or release was created.
