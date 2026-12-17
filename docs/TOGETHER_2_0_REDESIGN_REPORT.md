# TOGETHER 2.0: premium redesign report

Date: 2026-12-17. The work was done directly in the existing app (`04_APP`): no demo app, no new mock data, no simulated purchases. All API calls, the database, auth, Stripe billing, posts, messages, calls, clubs, communities, quests, the shop and admin work as before.

## 1. What was redesigned

### Design system (centralized)
Everything lives in `src/app/globals.css` and `src/components/ui/core.tsx`.

**Tokens** for light and dark:
- `--card-fill`, `--card-sheen`, `--card-edge`, `--card-hi`, `--shadow-card`
- `--field-fill`
- `--glass-bar`, `--glass-bg`, `--glass-edge`, `--shadow-float`
- `--glow-accent`, `--accent-grad`, `--accent-text`
- `--amb-1/2/3` (ambient light)

**Radii:** control 12, field 14, card 22, panel 24, sheet 28.

**Layout variables:**
- `--top`, `--dock`, `--float` place the floating navigation and toasts.
- The dock includes `env(safe-area-inset-bottom)`.

**Frames.** `.frame` is the structural element: a translucent card with a lit top edge. `.frame-hero` is the hero version, with accent light in one corner.
- A frame inside a frame, a post or a dialog dissolves into a hairline. This keeps nested boxes from piling up.
- Sibling frames get 16 px of spacing, except inside grid, flex and space-y layouts.

**Themes.** The default stays dark and deep (`#08070e` background, violet accent). Settings → Appearance → Theme now has a gallery with five palettes: Midnight, Aurora, Ocean, Ember and Graphite.
- Each changes the background, surfaces and ambient light.
- Light mode keeps its own palette variants (ambient light only).
- The choice is applied before first paint by the inline theme script, so the page doesn't flash on load.
- The accent colour, motion, glass and density choices that already existed still apply on top of it.

**Components:**
- Buttons are capsules. The accent button uses the gradient, an inset highlight and a glow.
- Fields are softly inset with an accent focus glow.
- Switch, Chip, Badge, Avatar fallback, Tabs (segmented glass track with a sliding pill), Notice and Empty (floating glowing orb) were all updated.
- Modals and sheets get a 6 px backdrop blur.
- Toasts are glass capsules with an icon that pops in.

### Navigation (original design)
- **Desktop:** a floating glass capsule bar, 64 px high, max 1320 px wide, detached from the edges. A sliding pill with an inner light marks the active section. Counts glow.
- **Explore menu:** a large glass panel with icon tiles.
- **Phones:** a floating glass dock with a sliding pill and a gradient Create button. It sits above the home indicator (safe area). Over full-screen media it turns dark.
- **Menu sheet:** a gradient profile row, a Coins row and icon tiles.

The brief mentions a video as inspiration for the navigation, but **no video was supplied**. The navigation is an original design.

### Screens

| Screen | What changed |
|---|---|
| Feed | Greeting with an eyebrow and gradient title; hero composer frame with pill quick actions; each post is its own frame in a 14 px grid; gradient quota dots. |
| Friends: Planet | The globe section has a lit edge, accent light behind the globe, a gradient headline and a glowing "Find a Friend" button. |
| Friends: Browse | Header with an orbit and ping "searching" mark and a suggestion count. The swipe card is a glass hero frame with a pulsing ring around the avatar and an "N in common" badge. Two faded frames behind it show the stack. Accept and Skip drag labels are glass pills. The actions are round Skip, Later and Accept buttons (Accept uses the gradient and glows). |
| Messages | Framed conversation list and thread on desktop. Active chat is accent-tinted. Unread counts use the gradient. Your bubbles use the gradient; others' bubbles are glass. Each message rises in. The send button pops in when you start typing. |
| Calls | Accent glow behind the peer; two pulsing rings while ringing; a glass control bar; red and green buttons glow. |
| Clubs, Communities, Events, Activities | `PageLead` heroes are framed with the photo inset. Club, community and event cards are framed and lift on hover. Lists rise in one after another. Club and community detail heroes are framed. |
| Profile | Hero frame with a floating shadow. Your own profile shows a strip with your **plan** (link to Premium), your **Coin balance** (from `/api/badges`) and **Quests**. |
| Shop | Product cards are framed with a sweep of light on hover. The showcase is a hero frame. When a piece becomes yours, the preview plays a sweep of light. This is driven by the real `owned` state after the purchase API call, not simulated. |
| Quests | Each category is one framed list. Progress bars glow and fill on load. The Claim button has a sheen. "Claimed" plays a small celebration. |
| Coins | Hero balance card with a floating coin glow; the history is a framed list. |
| Settings | Theme gallery; framed sticky section rail with pill items; option buttons glow. |
| Feedback | The form is a hero frame. Categories are selectable tiles. The thank-you view is framed with a celebrating check. The history is a framed list that rises in. |
| Account banner, notifications, premium, download, create, calendar, admin | Converted from the old flat `surface` to frames. |

## 2. Motion system

**Durations:** `--dur-1/2/3` = 140, 240, 420 ms. **Easing:** `--ease-out-expo`, `--ease-gentle`, `--ease-standard`.

- **Page transitions:** 0.32 s fade; page content rises in a stagger (`.page-body > *`).
- **Lists:** `.stagger` (cards one after another) and `.reveal` (with an index).
- **Navigation:** shared-layout sliding pill (`layoutId`) in the bar, the dock and the tabs.
- **Buttons:** hover brightness or edge, press scale (`.press`, IconButton 0.9); cards lift with an accent edge (`.lift`).
- **Modals, menus, sheets, toasts:** spring entrances (motion/react).
- **Background:** ambient radial light drifting over 48 s, plus a faint dot grid.
- **Skeletons:** a sweep with an accent tint.
- **Micro-interactions:**
  - Like and save: the heart or bookmark beats, and a ring bursts. This fires only after a real tap, through `data-touched`.
  - Messages rise in; the send button pops in.
  - Quest progress fills; claims celebrate.
  - Purchases sweep with light.
  - Matching rings pulse.

**Reduced motion:** the system setting and the in-app "Reduce motion" choice both stop every animation, including the ambient light and the infinite rings, and cut transitions to 0.01 ms.

**Reduced transparency:** frames and glass turn solid.

**Performance:**
- Animations use only `transform` and `opacity`.
- The ambient light is one fixed pseudo-element.
- Entrance animations use `backwards` fill, so no transform stays on an element after it has entered. This keeps `position: fixed` children (menus, docks) correct.

## 3. Functionality checked and fixed

- A component class (`.frame`) can't take Tailwind variants (`md:frame`). Responsive frames use explicit utilities instead.
- Arbitrary multi-layer backgrounds must use `[background:…]`. `bg-[…]` with two layers was invalid and was corrected.
- Frames used for structure inside dialogs (menu sheet profile row, Empty orb) were changed to plain styling so the dissolve rule doesn't flatten them.
- Entrance animations changed from `both` to `backwards` fill, so a leftover transform can't break fixed children.
- **Regressions found by the UI tests and fixed:**
  - At 1360 px the new desktop bar was 17 px too wide, and every page scrolled sideways. Link icons now show only from 1536 px (`2xl`), and the link padding is slightly tighter below that.
  - At 768 px the feed was 100 px too wide, because `.post-stack` became a grid whose single column grew to its widest post. The column is now `minmax(0, 1fr)`.
  - A temporary probe spec was used to locate both and was deleted afterwards.
- **Launcher:** `scripts/start.mjs` no longer runs `npm ci` while TOGETHER is running, and only one window installs at a time. Details are in `MASTER_PRODUCTION_COMPLETION_REPORT.md` → Environment incident.

## 4. Testing (measured)

| Check | Result |
|---|---|
| `npm run typecheck` | pass (no errors) |
| `npm run lint` | pass (no output) |
| `npm run test:e2e` | **183 passed, 0 failed** |
| `npm run test:storage` | **18 passed, 0 failed** |
| `npm run test:ui` | First run: 4 desktop failures (pages scrolled sideways; fixed, see section 3) plus 4 `ios-webkit` failures (browser executable missing). After the fixes, desktop + mobile + app projects: **81 passed, 1 skipped, 0 failed**. `ios-webkit` not runnable on this PC. |

Browser check on a local preview (127.0.0.1, separate preview database, throw-away `@e2e.together.test` account, deleted afterwards):
- **Pages loaded:** Feed, Discover, Events, Activities, Notifications, Premium, Settings, Friends (Planet and Browse), Messages, Communities, Clubs, Profile, Shop (Featured, Quests, Coins) and Feedback.
- **Widths:**
  - desktop 1280×800 and the pane's own width
  - 375 px phone (dock)
  - 291 px (narrowest)
- **Errors:** none in the browser console and none in the server log.

## 5. What remains incomplete or untested

- **No reference video was supplied.** The navigation is an original design, not modelled on it.
- **Themes are per device** (localStorage `tg-palette`), not synced to the account. Syncing would need a `palette` column in `user_preferences` and a migration.
- **Safari / iOS WebKit is untested.** The Playwright WebKit project can't run on this PC because its browser executable is missing (possibly quarantined by the antivirus). Glass relies on `backdrop-filter`, which Safari supports, but this was not measured.
- **A live call and a chat with a second person were not exercised in the browser.** Calls need two signed-in devices. The e2e suite covers the message and call APIs.
- **Unused styles:** no old style rules were deleted. Several old utilities (e.g. `.surface`) are still used by screens that weren't converted, so removing them needs a separate audit.
- **Not every screen got a bespoke treatment.** Admin and owner-console internals, onboarding and the legal pages use the new tokens and components but weren't individually restyled.

## 6. Changed files and backups

Backups of the originals are in `_backup/together-2.0-2026-12-17/`:
- `globals.css`, `core.tsx`, `overlay.tsx`, `toast.tsx`, `nav.tsx`, `shell.tsx`, `theme.tsx`, `motion.tsx`, `layout.tsx`, `preferences.ts`
- friends view, chat list and thread, chat `[id]` view, call provider, groups, planet panel
- shop view, featured, coins, quests, item dialog, item tile, catalogue
- profile view, feedback view, club and community detail views

**Changed without a prior backup** (no git history, so their originals are not preserved):
- `src/components/discover.tsx`, `src/app/(app)/home/view.tsx`, `src/app/(app)/settings/view.tsx`
- `src/components/account-banner.tsx`, `src/components/effects.tsx`
- `src/app/(app)/chats/layout.tsx` (the copy named `chats_layout.tsx.note-already-modified` is the *new* version)
- the other files converted from `surface` to frames:
  - activities page, new-community page, create editor, events calendar
  - notifications page, premium view, download view
  - activity card, admin, install

All of these edits are class-name changes only.

Also changed: `src/app/layout.tsx` (theme script) and `docs/MASTER_PRODUCTION_COMPLETION_REPORT.md` (incident follow-up).
