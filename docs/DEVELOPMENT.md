# TOGETHER · web app

TOGETHER is a social platform for finding people to do things with: a feed of
posts and short videos, friends (including random matching on the **Planet**),
Discord-style messages with voice messages and 1:1 calls, verified clubs,
events and communities. It runs as one Next.js app with its own PostgreSQL
database. Nothing needs to be installed except Node.js.

## Start

Windows: double-click **`START_TOGETHER.bat`** in the project folder.

Any system:

```
cd 04_APP
npm run together          # production build + server, opens the browser
npm run together:dev      # hot-reload development server
```

The launcher checks Node.js, installs dependencies, creates `.env.local` with
random secrets on the first run, starts the bundled PostgreSQL 18, applies the
database migrations, checks Row Level Security and starts the app on
http://localhost:3000.

Make your first account an administrator:

```
npm run make-admin -- you@example.com
```

Without an e-mail provider, e-mails (verification, password reset, parental
consent) are only saved to `data/outbox/`: nobody receives them, and the app says
so on the verification screen. See **E-mail with Gmail** below.

## What's inside

| Area | Where | Notes |
|---|---|---|
| Sign-up, age check, onboarding | `src/app/(auth)`, `src/app/onboarding`, `src/server/consent.ts` | Birth date and country of residence required; the server calculates the age. Minimum age and parental-consent age come from a per-country policy (**Admin → Age & consent**; default: minimum 13, consent below 14 — a product setting pending legal review). Under the consent age, a parent confirms by e-mail on `/guardian-consent`; until then the account is restricted. Every decision is recorded with policy version and time. |
| Landing | `src/app/page.tsx` | Get started / Download App, ways in, product rows (feed, clubs, communities, events), safety, pricing from `PLANS`, download (real builds only), FAQ, scroll reveals that respect reduced motion. |
| Feed | `src/app/(app)/home`, `src/server/ranking.ts` | For you / Following / **Nearby** (posts from your city, only from people who show their city, only within your age group) / **Trending** (likes, comments, saves and shares from the last 7 days, cooling down with age) / Videos. "For you" is ranked from real signals (interests, learned affinity, friends and follows, clubs, communities, city, language, engagement, freshness) with creator/topic diversity, and says why each post is shown. Not interested / Show less from … / Hide / Report. Free plan: 2 posts per week, enforced on the server; the composer shows what's left. **Feed preferences** (Settings → Feed preferences, `src/components/feed-settings.tsx`, `/api/settings/feed`, `src/lib/feed-prefs.ts`, migration `0028`): which kinds appear in For you (text and photo, videos, questions, team searches, friendship posts, clubs and communities, gaming), feed languages and up to 10 favourite games, which add to the ranking score. At least one kind stays on. If the last 90 days and these preferences leave nothing, For you falls back to older posts of every kind (hidden posts, muted creators and hidden topics stay out). |
| Questions & answers | `src/app/(app)/questions`, `src/server/questions.ts`, `src/components/questions.tsx`, `src/components/post/comments.tsx`, `/api/questions`, `/api/questions/similar`, `/api/posts/[id]/accept`, `/api/comments/[id]/like`, migration `0028` | Questions are posts of type `question` with a category (Technology, Gaming, Education, Software, Lifestyle, Sports, Communities, Other). Browse, search, filter by category, answer state (unanswered, answered, solved) and the asker's language. Answers are comments; they can be liked and replied to, and the asker can accept one answer from someone else (checked by a trigger). Similar questions (pg_trgm on the title) are shown while asking and under each question; questions are never merged. |
| Create (+) | `src/app/(app)/create` | Photo, video, text and team-search posts; club and community announcements. |
| Friends · Planet | `src/app/(app)/friends`, `src/server/planet.ts` | 3D planet, filters (age, gender, languages, interests, country, when you're free), search up to 10 minutes, the most compatible person wins (score 0–100 from real profile overlaps, shown with its reasons), intro chat with Accept/Decline. Also Browse, Requests, Friends. |
| Messages | `src/app/(app)/chats`, `src/server/chats.ts`, `src/server/calls.ts` | Direct and group chats, photos, voice messages, read receipts, online status (respects privacy), message search, 1:1 voice/video calls (WebRTC), block/report. |
| Clubs | `src/app/(app)/clubs` | Verified organisations (Pending → Under review → Information required → Verified / Rejected / Suspended). Staff review documents, ask for more information, add internal notes; owners answer and upload extra documents; full history on both sides. Activities, schedule, photos, membership, announcements, events. |
| Events, communities | `src/app/(app)/events`, `src/app/(app)/communities` | Community chat rooms and voice rooms. Events: list or **month calendar**, in person or **online** (the join link is shown only to registered participants and organisers), limits, reminders, .ics export. |
| Invitations | `src/server/invites.ts`, `src/components/invite.tsx` | Invite friends to a community, club or event. Friends only, same age group, once per friend; an owner's or moderator's invitation lets the friend into a private community (or a club that reviews members) without a second approval. |
| Creator dashboard | `src/app/(app)/dashboard`, `src/server/dashboard.ts` | For people who run clubs, communities or events: new members, interactions, views and registrations (30 days vs the 30 before), 12-week charts with a table view, pending requests, upcoming events, top posts, recent activity, plan usage. Counts only other people's actions. |
| Onboarding | `src/app/onboarding` | Welcome → interests → goal → place → picked for you (real communities, people, clubs and events, with Join/Add/Save) → profile. |
| Desktop app | `desktop/` | Electron app for Windows/macOS: see DEPLOYMENT.md §11. |
| Settings | `src/app/(app)/settings` | Profile, account, privacy, notification types, appearance (theme, accent, motion, transparency), app icon, subscription, devices, blocked people, your data (GDPR export, deletion), help and problem reports. Appearance is saved to the account. |
| Download · PWA | `src/app/download`, `public/sw.js`, `src/components/install.tsx` | Installable web app: detects iPhone/iPad, Android and computers, real Install button where the browser supports it, step-by-step instructions otherwise, offline page. No store links until native apps exist. |
| Premium | `src/app/(app)/premium`, `src/server/billing.ts` | FREE · PLUS €2.99 · MASTER €7.99 · CLUB €9.99 per month through Stripe Checkout. |
| Admin | `src/app/(app)/admin` | Reports, problem reports, members, club verification, venues, posts, communities, subscriptions, interests, filter terms, age & consent policy, audit log. |
| Shop · Coins · Quests | `src/app/(app)/shop`, `src/server/shop.ts`, `src/lib/shop.ts`, `src/components/cosmetics/`, migration `0026` | Featured, Cosmetics, Coins and Quests tabs. Coins move only through `app.coin_post` (row lock, idempotency key, no negative balance); purchases through `app.shop_purchase`, quest rewards through `app.quest_claim`. Cosmetics are applied and removed on the profile (`/shop/customize`); there is no separate inventory and no achievements system. The 20 Signature banners (migration `0027`) are files in `public/assets/shop/banners/`; avatar-frame artwork was not supplied, see `docs/SHOP_ASSETS.md`. Plan Coin rewards are paid only from a verified Stripe invoice webhook, once per invoice, and the amounts are set in the owner console (all 0 and off until then). |
| Feedback Center | `src/app/(app)/feedback`, `src/server/feedback.ts`, `src/lib/feedback.ts` | Its own menu entry. Bug, feature, UI/UX, general and other; an optional screenshot is re-encoded to WebP without metadata. Status history (Received → Under review → Planned → In progress → Completed / Declined) and team answers notify the member. Duplicate texts and floods are refused. |
| Owner console | `together-admin/` (port 3100) | Separate private app: overview, users, moderation, clubs, communities, promotions, payments, subscriptions, analytics, **Coins economy, Shop & cosmetics, Quests, Feedback**, notifications, platform, security, releases, settings. Owner-only sessions, CSRF, IP allow-list, rate limits and an append-only audit log. Packaged as `TOGETHER-ADMIN` (`dashboard-admin/`). |
| Legal | `src/app/legal` | Privacy policy, terms, guidelines, imprint, credits. |

## Configuration (`04_APP/.env.local`)

The launcher creates the file from `.env.example`. Never commit it. The app
works without the optional services below and says clearly in the UI what is
missing instead of pretending.

| Service | Variables | Without it |
|---|---|---|
| Stripe payments | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PLUS/MASTER/CLUB` (run `npm run stripe:setup`), optional `STRIPE_PORTAL_CONFIGURATION` | Plans are shown, but checkout explains that payments aren't set up. Nothing is ever simulated. |
| E-mail | `GMAIL_USER` + `GMAIL_APP_PASSWORD` (Gmail), or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Mails are only saved to `data/outbox/`; the verification screen says e-mail isn't set up. |
| Calls across networks | `NEXT_PUBLIC_STUN_URLS`, and for strict networks `TURN_URLS` + `TURN_SECRET` (coturn `use-auth-secret`) | Calls and voice rooms connect on the same network only. |
| Legal details | `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL`, … | The imprint shows a notice that the operator details are missing. |
| External database | `DATABASE_MODE=external`, `DATABASE_ADMIN_URL`, `DB_APP_PASSWORD` (`DATABASE_URL` is derived) | Bundled PostgreSQL 18 in `data/postgres`. |
| Upload bucket | `STORAGE_DRIVER=s3` + `S3_*` | Files in `data/storage` on this computer. |
| Error reports | `ERROR_WEBHOOK_URL` | Server errors are only written to the log. |

Putting TOGETHER online (HTTPS, proxy, database, storage, backups, legal
checklist): see **[DEPLOYMENT.md](DEPLOYMENT.md)**. A free public **test** version
on Render (Blueprint `render.yaml`) with Neon Free, Firebase Authentication Spark and Cloudinary Free: **[DEPLOY_RENDER.md](DEPLOY_RENDER.md)**.

### Connect Stripe

1. Put a test key (`sk_test_…`) into `STRIPE_SECRET_KEY`.
2. `npm run stripe:setup` creates the three monthly prices and saves their ids.
3. Webhook: locally `stripe listen --forward-to localhost:3000/api/stripe/webhook`
   and copy the `whsec_…` value into `STRIPE_WEBHOOK_SECRET`; online
   `npm run stripe:setup -- --webhook` with `APP_URL` set to your https address.
4. Restart TOGETHER. Test card: `4242 4242 4242 4242`.

### E-mail with Gmail

TOGETHER sends through `smtp.gmail.com` on port 465 (TLS) with Nodemailer.

1. Use the Gmail account that should send the mails (ideally a separate one, e.g. for support).
2. Turn on 2-Step Verification: Google Account → Security → 2-Step Verification.
3. Create an App Password: Google Account → Security → 2-Step Verification → App passwords
   (https://myaccount.google.com/apppasswords). Google shows 16 letters.
4. In `04_APP/.env.local` set `GMAIL_USER=` the address and `GMAIL_APP_PASSWORD=` the 16 letters.
   Your normal Gmail password does not work here.
5. `npm run mail:test` checks the login; `npm run mail:test -- you@example.com` also sends a test mail.
6. Restart TOGETHER. The verification e-mail ("Welcome to TOGETHER — Verify your email") has a
   VERIFY MY EMAIL button and a 6-digit code; either one verifies the account once, within 24 hours.

Gmail allows about 500 recipients a day on a normal account. For more, use a transactional
provider through the `SMTP_*` variables.

## Scripts (`04_APP`)

| Command | What it does |
|---|---|
| `npm run together` / `together:dev` | Launcher (see above). Flags: `--dev`, `--no-browser`, `--check`. |
| `npm run db:start` | Only the database. |
| `npm run db:migrate` | Apply new migrations (`db/migrations/*.sql`). |
| `npm run db:backup` | Export every table to `_backup/db-<time>/` (JSON). Copy `data/storage` too for uploads. |
| `npm run db:audit` | Read-only security check: Row Level Security and policies on every table the app can reach, app role without special rights. |
| `npm run make-admin -- <email>` | Give an account the admin role. |
| `npm run stripe:setup` | Create Stripe products and prices. |
| `npm run typecheck`, `npm run lint`, `npm run build` | Checks. |
| `npm run test:storage` | Upload-bucket client: AWS Signature V4 reference signatures and a signature-checking local S3 server (no account needed). |
| `npm run start:render` | Start command of a hosted deployment (Render): checks the configuration, migrates the external database, checks the bucket, then serves. `-- --check` stops before serving. |
| `npm run test:e2e` | End-to-end API test against a fresh server on port 3199 (needs the database running; stop `together:dev` first, since Next allows one dev server per folder). |
| `npm run test:ui` | Browser tests (Playwright, in the Microsoft Edge that ships with Windows) against a fresh server on port 3198: sign-up, code verification, onboarding, Discover, search, activities, every section on desktop and a 375 px phone, the installable app. Stop `together:dev` first. |
| `npm run desktop:build:win` / `desktop:build:mac` | Build the desktop installer into `public/downloads/desktop/` (see DEPLOYMENT.md §11). |
| `npm run desktop:start` | Run the desktop app from source against `TOGETHER_URL` (default http://localhost:3000). |
| `npm run test:desktop` | Desktop app tests (Electron window, menu, link rules, offline page, packaged build's fuses). Needs a built installer for the last test. |
| `npm run mail:test [-- address]` | Checks the e-mail login (Gmail or SMTP); with an address, also sends a test e-mail. Never prints secrets. |

## How it works

- **Database:** PostgreSQL with Row Level Security on every table. The app
  connects as `together_app`; each request runs as the signed-in member
  (`app.uid()`), and the few system jobs (matching, call bookkeeping,
  maintenance) run with an explicit system context. Migrations live in
  `db/migrations` and are applied in order by the launcher.
- **Realtime:** PostgreSQL `LISTEN/NOTIFY` → Server-Sent Events
  (`/api/realtime`). Messages, read receipts, notifications, Planet
  matches and call signalling all use it.
- **Calls:** WebRTC peer-to-peer. The server only relays the connection set-up
  (offer/answer/ICE) and records the call (missed, declined, duration) in the
  chat. Audio and video never pass through the server.
- **Uploads:** stored under `data/storage`, checked by content (magic bytes),
  images re-encoded with sharp, metadata stripped. Club verification documents
  are encrypted (AES-256-GCM) and deleted 30 days after the decision.
- **Safety:** adults and under-18s are separated in search, Planet, teams,
  messages and calls; blocking stops messages, calls, Planet matches and visibility both ways;
  text is checked against a filter list; reports go to the admin queue.

## Known limitations

- Calls are 1:1 between friends. Group calls exist as voice rooms in
  communities, not in group chats.
- Without a TURN server, calls between very restrictive networks (some mobile
  carriers, corporate firewalls) can fail to connect; the app then says so.
- Browser alerts need the tab to be open (in the background is fine). There
  are no push notifications to a closed browser or phone, and no native
  iOS/Android apps yet (the web app can be installed from `/download`).
- Parental consent is confirmed by e-mail, which proves access to that inbox,
  not the parent's identity. The age thresholds need a legal review per
  country (see DEPLOYMENT.md §8).
- Installed-app icons can't be changed after installation (a browser rule);
  the chosen icon applies to the browser tab and to new installs.
- The Windows installer is unsigned until a code-signing certificate is set
  (`CSC_LINK`), so SmartScreen warns. No Mac build has been made (it needs a
  Mac and an Apple Developer ID). Desktop auto-updates need
  `TOGETHER_UPDATE_URL`; without it the app only tells you when a newer
  version is on the download page.
