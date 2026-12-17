# TOGETHER V4 · inspection and implementation checklist

Status: Approved Shared Line implementation and local V4 validation complete. See V4_IMPLEMENTATION_REPORT.md for test evidence and native/production release limitations. The approved raster is the canonical master.

## Baseline and preservation

The current application is the working baseline, including the existing dashboard described by the user as Claude's work and the V1 changes completed in this chat. The dashboard was already present before that redesign. Source provenance cannot be assigned reliably from the current uncommitted tree, so this audit identifies actual existing behavior rather than attributing individual lines to an author.

- Member root: `04_APP`, Next.js 16.5 / React 19 / TypeScript / Tailwind 4 / SWR / Motion. Inventory: 60 page files and 146 API route files.
- Owner application: `04_APP/together-admin`, 12 page files and 30 API route files, independent Next configuration, frontend, routing, styling, public assets, development workflow and production build. It uses parent-installed packages. It is not an embedded member-app dashboard.
- Member data: PostgreSQL through parameterized queries with user/system/guest transaction context and RLS. Hosted Neon compatibility and current database contracts must remain intact.
- Member identity: HTTP-only opaque sessions, Firebase identity/session verification and revocation when configured, server-side role/status authorization. Existing guardian and safety restrictions remain in force.
- Owner data: server-only PostgreSQL connection using the configured owner database connection, shared public feature data and restricted `owner_admin` schema. No connection secrets are sent to the browser.
- Distribution: install-prompt capture, PWA manifest/service worker, platform guidance, Electron packaging and Android Gradle project. Native links are gated by actual verified local release manifests or configured HTTPS distributions. No native iOS project was found; iOS currently uses web installation.
- Appearance: dark is already the first-use default; light and system preferences persist locally before first paint. Member accent/density/reduced-motion controls exist. The console has independent dark/light appearance.
- Sound: existing synthesized call ring/ringback; no complete shared sound identity or dedicated sound settings section.
- Preserve existing member routes, staff tools, feature API contracts, schemas, pricing configuration, Firebase/Neon configuration and independent owner authentication.

## Existing owner application: requirement comparison

| Requirement | Existing implementation / evidence | V4 action |
| --- | --- | --- |
| Separate application | `together-admin/package.json`, `next.config.ts`, app layout, own styles, localhost 3100 workflow | Preserve; improve in place |
| Overview | `services/stats.ts`, overview view: registered/active/new/banned/suspended counts, subscription/revenue summary, registrations, activity, moderation, quick health checks | Preserve data, improve hierarchy and clarify all-time versus selected-period labels |
| Financial overview | `services/stripe.ts`, `finance.ts`, payments view: gross/refund/fees/net, status, balance transactions, payouts, Stripe balance, multi-currency separation and monthly charts | Preserve read-only provider integration; improve period summaries and yearly presentation using real data |
| Payment fallback | Verified webhook records when Stripe is unavailable; source labels, unknown fees/balance shown unavailable | Preserve honest availability; audit limits and fallback calculations during implementation |
| User management | Search by identity/name, status/plan/join-date filters, pagination, sorting; account detail, subscription, payment, activity, safety and moderation history | Preserve services; improve tables and detail composition |
| Ban / unban / suspend / warn | Existing transactional moderation actions, member notification, append-only owner history and main audit records | Preserve validation and effects; test each action again after changes |
| Reports and appeals | Counts and member report summaries; appeal list and decisions in console. Full report queue/resolution remains in the main staff tools | Extend existing moderation service and UI with an owner report workflow; reuse underlying report data and semantics |
| Subscription management | Free/Plus/Master member plan filters, paid subscription source/prices/status, Club mapping, cancellation dates, admin-grant visibility | Preserve actual backend/Stripe plans; improve coverage and subscription history. Do not invent prices or add billing mutations without coherent backend support |
| Moderation and security | Sign-in events, lockouts, owner session list/revocation, suspicious security events, moderation history and hash-chain verification | Preserve; improve security workspace and review affordances |
| Releases | Draft/edit/publish lifecycle, immutable published releases, announcements, provider-backed deploy/rollback and CI/commit information | Preserve audited flows, confirmations and step-up authentication |
| Platform control | Maintenance mode, registration controls and feature flags with reason/audit requirements | Preserve; improve responsive controls and feedback |
| System status | DB latency/version/size/connections, main app API health, provider availability, Node/build information, `job_runs` and `system_errors` | Preserve sources; distinguish configuration presence from a live provider health check |
| Analytics | Daily registrations, cumulative users, posts/comments/events/messages, safety, activity recency, countries and plan distribution; custom ranges up to 400 days | Add explicit subscription conversion and visible community activity using clearly defined real measurements. Do not imply historical daily active-user measurements from a single last-active timestamp |
| Charts | Existing custom responsive SVG line/bar/sparkline components, legends/tooltips and alternative tables | Preserve accessibility and interactions; improve layout, series identity and animation |
| Filtering and search | Debounced search, server pagination for users/security, client filters for provider lists, shared date-range state | Preserve; inspect bounded-list/truncation notices and performance at scale |
| Notifications | Existing toast feedback and setup/session warnings; no dedicated persistent owner notification center | Add derived actionable inbox/center using existing reports/security/health/release sources; avoid duplicate alerts or fabricated records |
| Responsive shell | Grouped nav, collapsible rail, quick navigation modal, mobile focus-trapped/inert drawer | Preserve strong existing behavior; refine identity and motion |
| Two-click access | Main Admin entry -> `/admin/access` -> audited server-authorized destination; owner app authenticates separately | Open a dedicated tab/window safely while retaining role/status/origin checks and independent owner MFA; handle blocked navigation |
| Themes | Independent dark/light console; dark/light/system member theme, persistent first paint | Polish individually and keep preferences consistent |

## Authentication and authorization audit

Owner pages are authorized in the console layout through database-backed owner sessions; the proxy alone is not trusted. Feature APIs, including the detailed health endpoint, use `ownerRoute`, which enforces owner session, IP rules, origin/CSRF on writes, request limits, JSON validation and private/no-store responses. Public authentication routes still enforce origin/IP/body rules.

Sessions store only token hashes in the database, expire after idle and absolute limits, enforce MFA stage separation and are revoked when appropriate. Production rules require strong credentials, MFA and HTTPS secure host cookies. Sensitive changes require password step-up. Audit events are append-only and hash-chained. Existing CSP, referrer, framing and robots protections must remain.

The main launcher requires an active administrator both for the page and POST, validates the configured separate origin and logs access. A main-app admin is not automatically an owner-console user. At inspection the launcher used same-tab navigation. V4 now opens the independently authenticated console in a dedicated tab with a blocked-popup fallback.

## Inspection scope

Reviewed the member routes, shared shell/controls/theme/motion, feed/post/discovery/chat/settings/install integration points and branding references. Reviewed the separate owner's pages and reusable shell, UI/confirmation dialogs, charts, page tools, API/client model, auth/session/crypto/audit/database/config layers and all service domains: stats, finance, Stripe, users, moderation, security, settings, platform, health, ranges and deploys. The source/API inventory is saved alongside the V4 concept review.

Existing validation evidence is documented in `PREMIUM_REDESIGN_REPORT.md`: both builds/lint, 155 main API checks, 58 owner API/security checks, 63 member browser tests, 9 owner browser tests and 8 Firebase emulator integration checks passed during V1. Those are historical baseline results, not claims that unimplemented V4 features have passed.

## Ordered execution checklist

- [x] Inspect main application and distribution architecture.
- [x] Inspect existing separate admin frontend, pages, components, services, authentication and APIs.
- [x] Compare existing admin capability with V4 and record gaps.
- [x] Record preservation rules and implementation checklist.
- [x] Generate three new people/community/unity icon ideas, with realistic tiles and exact small-size previews.
- [x] Present concepts and allow selection, modification or rejection of all three.
- [x] Receive final explicit icon approval: A Shared Line.
- [x] Refine approved direction, validate small-size/monochrome geometry and export production assets.
- [x] Replace approved branding across web/favicon/Apple/PWA/Android/desktop/loading/metadata; search for stale references.
- [x] Redesign composition and surface variety across landing, auth, onboarding, profile, dashboard, feed/posts/comments, discovery/search, communities/clubs, chat, notifications, settings and shared overlays/states.
- [x] Polish dark/light/system themes, persistence and no-flash behavior.
- [x] Add consistent social/discovery/message/onboarding motion while preserving reduced motion and responsive input behavior.
- [x] Research legitimate sound libraries first, verify licenses/attribution, then implement a restrained sound event system.
- [x] Add persistent master, volume, notification, interaction and per-category sound controls with user-initiated previews and no unnecessary autoplay.
- [x] Implement prominent platform-aware Download TOGETHER action using actual native artifacts or available PWA/manual installation paths.
- [x] Improve the existing admin identity, reports, analytics gaps and notification center; keep working data flows and security.
- [x] Update two-click opening to a dedicated tab/window with secure authorization and honest fallback.
- [x] Verify current stable dependency releases and security advisories, check compatibility, update shared/desktop lockfiles where justified, and document deferred majors.
- [x] Run builds, TypeScript, lint, unit/security/API suites, Firebase regression, member/admin browser flows, theme/sound/install checks, all target viewports and performance/motion checks.
- [x] Fix discovered regressions and report actual test evidence, source/license inventory, dependency changes and remaining limits.

After final icon approval, continue automatically through the remaining tasks without requiring the user to repeat the brief. No production deployment has been requested by this document.
