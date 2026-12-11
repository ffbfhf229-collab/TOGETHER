# TOGETHER · Product transformation plan (Dec 2026)

Result of inspecting the codebase against the "Ultimate product transformation"
brief. TOGETHER is one Next.js 16 app (App Router, React 19, Tailwind 4,
motion) on PostgreSQL 18 with Row Level Security on every table, realtime via
`LISTEN/NOTIFY` → Server-Sent Events, WebRTC calls and Stripe billing. 57
tables, 11 migrations, 114 end-to-end API tests at the start of this round
(now 59 tables, 17 migrations, 135 tests; see TRANSFORMATION_REPORT.md).

Rule for this round: keep everything that works, fill the real gaps, test each
step. Nothing below is a mock: every feature is backed by tables, API routes,
server-side authorization and tests.

## Already in place (kept)

| Area | What exists |
|---|---|
| Visual system | Liquid-glass tokens (bars, panels, dialogs, toasts only), ambient background, motion tokens, reduced-motion and reduced-transparency support, floating sidebar and mobile dock with animated indicators |
| Auth & age | E-mail sign-up, verification, password reset, sessions; server-side age; per-country consent policy (admin-editable, default minimum 13 / consent under 14); parental consent by e-mail with evidence records |
| Feed | For you / Following / full-screen vertical Videos; explainable ranking (`src/server/ranking.ts`) with diversity; like, comment, reply, save, share, follow, report, hide, not interested, show less from creator; 2 posts/week on the server with remaining allowance; composer for text, photos, video, team searches, announcements |
| Friends | Browse with filters, requests, friends; Planet matching on real searchers (10 min, cancel, retry), compatibility score with reasons, intro chat, mutual accept, strict minor/adult separation |
| Messages | Direct and group chats, images, voice messages, read receipts, search, mute, hide, delete own message, 1:1 WebRTC calls with incoming-call UI, block and report |
| Clubs | Discovery with search/category/city, profiles (logo, cover, contact, website, schedule, photos, members, events, announcements), application with encrypted documents, staff review with checklist, information requests, history, suspension |
| Events | Create, discover, register (capacity), save, participants, venue approval |
| Notifications | Read/unread, mark all, per-type preferences, realtime |
| Settings | Theme, accent, motion, transparency, app icon, profile, privacy, notifications, sessions, password, subscription, export, deletion, help & FAQ |
| Admin | Reports, members, posts, communities, clubs, events, subscriptions, support, filter terms, consent policy, audit log, stats |
| PWA | Manifest, icons, service worker, offline page, `/download` with real install prompt and iOS steps, no store links |

## Gaps found → work in this round

| # | Gap | Plan |
|---|---|---|
| 1 | **No global search** | `/api/search` over people, posts, videos, clubs, events and interests with age/privacy/visibility rules; search overlay reachable from every screen (⌘K / Ctrl K, sidebar, mobile header) with type filters and recent searches (stored on the device only) |
| 2 | Feed feedback incomplete; no discovery areas; no questions | "More like this" and "Hide this topic" feedback that the ranking uses; a discovery rail (people you may know, recommended clubs, activities in your city, popular discussions) from real data; `question` post type |
| 3 | Planet is a flat dotted canvas | WebGL globe: lit sphere with procedural continents, ocean specular, atmosphere rim, stars, animated connection arcs, camera ease; 2D fallback and reduced-motion still frame; conversation starters from real shared interests; friendship-goal filter |
| 4 | Messaging lacks modern basics | Replies, emoji reactions, editing (15 min window, marked "edited"), typing indicator over realtime (no storage), pin and archive conversations |
| 5 | No event reminders | Done as: the 5-minute housekeeping loop reminds *registered* members about a day and about an hour before; once per start time (moving the event re-arms it), claimed atomically so overlapping runs never double-send; own notification setting; "Add to calendar" (.ics with a 1-hour alarm) |
| 6 | No interface density | Comfortable / compact setting, saved to the account |
| 7 | Profile misses clubs and events | Done as: Clubs and Events tabs on profiles, each with its own privacy setting (everyone your age / friends — the default / only me), never across the teen/adult line |
| 8 | Tests | End-to-end tests for every item above |

## Deliberately not done

- Native iOS/Android apps and store listings (the web app installs as a PWA).
- Push notifications to a closed browser (needs VAPID keys and a push service; noted for later).
- Group video calls in chats (voice rooms exist in communities).
- New paid features: plans stay as they are (prices come from Stripe; entitlements are enforced on the server).
