# TOGETHER · Glass OS redesign (Dec 2026)

Second pass over the visual system after the product transformation round.
Same app, same data, same API: this round changes how things look, move and
read, and fills a few UX gaps the redesign exposed. Nothing is mocked.

## What the inspection found

| Area | Finding |
|---|---|
| Tokens | Glass, surfaces and accents exist, but every glass element uses the same recipe, radii range from 14 to 30 px, and there is no type scale (sizes are written ad hoc: 13/14/15/19 px). |
| Background | Two blurred blobs drift forever behind the app: decoration that costs GPU time on every frame. |
| Navigation | Fixed 256 px sidebar (not collapsible); phone dock with a create button that only opens the composer. |
| Feed | One card style for every post type; on wide screens about 40 % of the window is empty. |
| Landing | The common "headline + photo collage + floating badges" template. |
| Onboarding | Works, but reads like a form rather than setting up an app. |
| Small bugs | Clubs sort select clipped ("Recommended f…"); empty states float up and down for no reason. |

## Identity: "Glass OS"

* **Canvas** – deep charcoal (#07080B → #0B0D12) with two *static* light sources
  (violet top-left, blue top-right) and a fine grain. Nothing moves on its own.
* **Three layers** – (0) canvas, (1) solid content surfaces with a hairline
  border and a 1 px top highlight, (2) glass only for things that float above
  content: navigation, menus, popovers, sheets, dialogs, toasts, search.
  Glass is tinted enough to read on any background (≥ 72 % fill in dark).
* **Accents** – electric blue (the default accent, still member-selectable) and
  a fixed restrained violet used only as the second stop of the primary
  gradient, focus glow and active indicators. Soft white text, not pure white.
* **Type scale** – Inter for text, Inter Tight for display. Named sizes
  (`display`, `title-1…3`, `body`, `callout`, `caption`, `overline`) replace
  ad-hoc pixel sizes in the redesigned screens. Headings get smaller and
  heavier-tracked rather than larger.
* **Shape** – 10 px controls, 12 px fields, 16 px cards, 22 px floating panels,
  28 px sheets. Large radii are reserved for things that float.
* **Motion** – 160 ms for state changes, 240–320 ms springs for things that
  enter or move; everything honours reduced motion (system or Settings).

Light theme stays available (Settings → Appearance) and gets the same
structure; dark is the signature look and the default for new devices.

## Work, in order

1. **Tokens and primitives** – CSS variables, type scale, radii, glass tiers,
   focus ring; Button, IconButton (with tooltip), inputs, Select, Tabs
   (segmented), Chip, Badge, Avatar (ring/presence), Card, Skeleton, Empty,
   Notice, new `Tooltip`, `Kbd`, `Sheet` behaviour of Modal, Menu, Toast.
2. **Navigation shell** – collapsible desktop sidebar (rail ↔ full, saved per
   device, tooltips when collapsed), refined phone dock with a create sheet
   (post, photo, question, team search, event, community, club application —
   each opens the real flow), page header with clear hierarchy.
3. **Landing, sign-in, sign-up, password reset, onboarding** – a product
   preview built from real UI components (clearly marked as an illustration,
   no invented numbers), editorial photo sections, intent-first onboarding
   (find friends / find a club / create a club / create a community).
4. **Feed** – distinct layouts per post type (text, question, photo, video,
   team search, announcements), type filter, refined composer, skeletons and
   empty states; a context rail on wide screens with real suggestions only.
5. **Profiles and groups** – member, club and community profiles with cover,
   identity block, actions and info panel; community creation as a guided
   flow with a live preview; club application restyled.
6. **Search, messages, notifications** – glass command-style search, chat list
   and bubbles, notification centre grouping.
7. **QA** – desktop/laptop/tablet/phone in both themes, keyboard and focus,
   reduced motion and transparency, type-check, lint, build, all end-to-end
   tests.

## Status (10 Dec 2026): all seven steps implemented

| Area | What changed |
|---|---|
| Type and shape | Named type tokens everywhere: 584 one-off pixel sizes in 67 files mapped to `text-body/callout/caption/micro`, bold headings softened to semibold (the wordmark keeps its weight). Radii tokens `--radius-card/panel/sheet`. |
| Landing | Product illustration built from real UI pieces, labelled "Illustration of the app. Names and content are examples.", pauses off-screen and in background tabs, still frame under reduced motion. Pricing says plainly when paid plans are not on sale (Stripe not configured). |
| Auth and onboarding | Shared auth frame (photo panel on large screens), sign-up stepper, tab title on every auth page. Onboarding starts with intents; the first pick decides where the member lands (`FIRST_STOP`), minors never see "create a club", each step opens at the top. |
| Feed | Layouts per post type (question block, team-search ticket, announcement strip, "why this" context line), type filter backed by the API (`/api/feed?kind=photo/video/team/question/announcement`), skeletons and an empty state per filter. |
| Profiles and groups | Generated tonal covers and tiles (`tonalCover`, `tonalTile`) instead of saturated gradients, profile-shaped skeleton, segmented explore switcher (words only on phones), community creation in three steps with a live preview built from the form. |
| Search, messages, notifications | Sidebar search field and `Kbd` hints, chat rows with a clear active state, bubbles that group runs from one sender, day pills, notifications grouped Today / Yesterday / This week / Earlier with a screen-reader label on the unread dot. |

Bugs found and fixed during QA: dropdown menu wrote a ref during render (React
Compiler rule); chat composer showed a scrollbar because of a fractional line
height; chat list rendered read and unread chats with the same weight; explore
switcher overflowed at 375 px; `/forgot-password` had no tab title; deleting
both members of a chat left an empty conversation behind (the deletion now
removes direct and group chats nobody is left in).

Verified: `tsc`, `eslint`, `next build` clean; end-to-end suite 135/135;
browser checks at 1440, 768 and 375 px in dark and light, keyboard focus order
and rings, reduced motion and reduced transparency (Settings), with throw-away
QA accounts that were deleted afterwards.
