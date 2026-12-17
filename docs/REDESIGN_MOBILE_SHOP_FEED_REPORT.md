# TOGETHER: premium redesign, mobile, shop, feed and Q&A. Report

Date: 2026-12-15. Everything below was measured in this session. All screen-size testing was done with
**browser emulation** (Playwright Chromium and the Claude desktop app's built-in browser).
**No physical phone, tablet or monitor was used.**

## 1. What was improved

- **One visual identity.** The neutrals in both themes are now tinted violet to match the brand
  colour, instead of a cold grey next to a violet accent. This covers the background, three surface
  levels, lines, three text levels and the glass bars, and the browser theme colour and error page
  match. Every screen uses these tokens, so the change carries through the feed, shop, profiles,
  messages and settings (`src/app/globals.css`, `src/app/layout.tsx`, `src/app/global-error.tsx`).
- **Shop as a marketplace.** A full-width **Signature showcase** sits at the top of Featured:
  - The artwork itself is the hero, crossfading between banners. On wider screens it shows how the
    banner looks behind your own avatar and name.
  - Below it: price or "Yours", rarity, previous and next buttons, "Try it on", and a rail of all
    20 banners.
  - Banner tiles in the catalogue are wide (3:1, 8:3 from `sm`) and span two columns, so banners
    are no longer squeezed into square cards.
  - The item dialog has "On my profile" and "Whole artwork" views.
  - Owned and worn items are marked "Yours" and "Wearing".
  - Prices, Coins, plan limits, purchases, ownership, equipping and payments are unchanged.
- **Profile.** The cover is cropped like a real banner (5:2 on phones, 3:1 from `sm`, capped on
  large screens), so shop banners show the way they were drawn. On phones the four stats sit on
  one row with the number above the label.
- **Touch targets.** A new `tap` utility gives small text controls ("See all", "All clubs", post
  timestamps, author names, "Post more", "Edit") a hit area at least 44 px tall on phones and touch
  screens without moving anything. Measured at 45 px.
- **Feed.** A "Tune your feed" control next to the kind filter opens the new Feed preferences. When
  you filter to Questions, an "All questions" link leads to the Questions page.

## 2. New features

- **Feed preferences** (Settings → Feed preferences):
  - Switches for what appears in For you: text and photo posts, videos, Q&A, team searches,
    friendship posts, clubs and communities, and gaming content.
  - Feed languages and up to 10 favourite games.
  - Your interests, with a link to edit them.
  - Hidden topics and creators (moved here from Privacy).
  - These settings change the ranking: posts by people who speak your feed languages score
    +1.5, and posts mentioning a favourite game +2.5. Kinds you switch off leave For you.
  - At least one kind must stay on.
- **For you is never empty.** If the last 90 days plus your preferences leave nothing, For you
  shows older posts of every kind. Hidden posts, muted creators and hidden topics still stay out.
- **Questions & answers:**
  - Categories: Technology, Gaming, Education, Software, Lifestyle, Sports, Communities, Other.
  - The new **Questions** page (in the menu under People) has search, category chips, an answer
    filter (All, Unanswered, Answered, Solved), a language filter and Load more. It uses two
    columns on large screens.
  - Answers can be liked. The asker can accept one answer from someone else; this is enforced by
    the API and by a database trigger. The accepted answer is shown first and highlighted, and the
    question is marked **Solved** in the feed and the list.
  - **Similar questions** appear while you type a new question ("Already asked?") and under every
    question. Questions are never merged.
  - Replies and comments keep working as before.
- **Create post:** asking a question now includes the category choice and the similar-questions
  hint. Video, photo, text, team search (LFG) and the existing Community entry are unchanged.
  Weekly post limits are unchanged.

Database: migration `0028_feed_preferences_questions.sql` is additive only. It adds
`user_preferences.feed`, `posts.question_category`, `posts.accepted_comment_id` (with a check and a
trigger), two indexes and the `comment_likes` table with row-level security. It was applied to the
main database after a backup (`_backup/db-2026-12-15T19-44-55`) and to the preview database. No
records were deleted.

## 3. Where the 40 assets are

- **Banners: 20 of 20.** `public/assets/shop/banners/banner_01.webp` … `banner_20.webp`, plus
  640 px and 1280 px copies in `public/assets/shop/banners/sizes/`. They are sold as 20 separate
  products in the Signature collection (migration `0027`).
- **Avatar frames: 0 of 20. Missing.** `public/assets/shop/avatar-frames/` is empty. The supplied
  `TOGETHER_AVATARS` folder holds 20 avatar **portraits**, not transparent frames. Under the rules
  (no new avatar artwork, no CSS stand-ins) none were invented. The shop already previews, sells,
  equips and removes frames everywhere; only the image files are missing. `docs/SHOP_ASSETS.md`
  explains how to add them.

## 4. Desktop resolutions tested

1280 × 900, 1440 × 900, 1600 × 900, 1920 × 900 and 2560 × 900 (emulated), on 13 screens: Home,
Questions, Shop, Shop → Cosmetics, Settings → Feed preferences, Messages, Discover, Notifications,
Create video, Communities, Friends, Premium and your own profile. Result: all 5 sizes passed (no sideways scrolling, no page errors). The shop and Questions were also checked by eye at 1440 in the built-in browser.

## 5. Mobile sizes tested

320, 360, 375, 390, 414 and 430 px wide (emulated touch screen), on the same 13 screens: no sideways
scrolling, and no control under 24 px either way (the minimum in WCAG 2.5.8). Result: all 6 sizes passed. Shop, profile, Questions, question detail and Feed preferences were also checked by eye at 375 in the built-in browser.

## 6. Tablets tested

768 × 1024, 820 × 1180 and 1024 × 1366 (emulated touch screen), same screens and checks.
Result: all 3 sizes passed.

## 7. Performance improvements

- Banners load through `srcSet` (640w, 1280w, 2172w) with `sizes`, so a phone downloads the 640 px
  file instead of the 2172 px original.
- Images are lazy by default. Only the shop's hero banner loads eagerly, with high fetch priority.
- Every banner and cover has a fixed aspect ratio, so the layout doesn't jump while images load.
- The shop and the Questions list show skeletons in their final shape while loading.
- Question search is debounced (300 ms), and similar-question lookups while typing are debounced
  (450 ms).
- Videos stay muted until you unmute, and preload only their metadata until they play (unchanged,
  checked).

## 8. Mobile optimisations

- No sideways scrolling at any tested width (measured; see 5 and 6).
- Finger-sized hit areas for small text links, through the `tap` utility.
- Filter and category rows scroll sideways inside themselves instead of wrapping into tall blocks.
- The bottom dock, safe areas and the chat composer above the keyboard were already handled and were
  not changed.
- The shop hero, banner tiles and profile cover use phone-specific aspect ratios.

## 9. Tests passed

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | pass |
| `npm run lint` | pass |
| `npm run build` (production) | pass, 152 pages |
| `npm run test:e2e` | **180 passed, 0 failed** (3 new: Q&A browsing and answer likes; accepting answers; feed preferences) |
| `npm run test:ui` (Chromium desktop + mobile) | **78 passed, 1 skipped**, including the new `tests/ui/responsive.spec.mjs` (14 sizes × 13 screens) |
| `npm run test:storage` | 18 passed |
| `npm run test:safety` | 69 + 61 passed |
| `npm run test:coins` | 33 passed |
| `npm run test:admin` | 73 passed |
| `npm run test:admin-ui` | 11 passed |
| `npm run test:desktop` | 3 passed |
| `npm run test:admin-desktop` | 13 checks passed (after rebuilding the admin app) |

Not run: the `ios-webkit` project. Avast blocks WebKit on this PC, and its settings were not changed.

The admin desktop app was rebuilt because its shop screens changed: `dashboard-admin/dist/TOGETHER-ADMIN-Setup.exe`. The member desktop app loads the website, so it needed no rebuild.

## 10. Anything unfinished

- **The 20 avatar frames.** The artwork was not supplied (see 3).
- **Physical devices.** Nothing was tested on a real phone, tablet or monitor. Safari/WebKit
  could not run here because Avast blocks WebKit's executables, and Avast settings were not
  changed.
- **The top of the mobile feed is still busy** (greeting, tabs, app banner, composer, quick types,
  quota, filters). It works and fits, but it was not redesigned.
- **Brief B asked for every screen to be rethought.** The shared colour tokens reach every screen,
  and the shop, profile, Questions and Feed preferences were redesigned. Messages, Discover,
  Settings (other tabs), Clubs and Events were checked for fit but not redesigned.
- **The brand mark's light "mist" colour** (`src/lib/brand-mark.mjs`, `#f6f7f8`) was not retinted
  to the new violet neutrals, so the generated icons stay as they are.
- **Community posts:** "Community" in the Create menu still creates a community. There is no new
  post type for posting into a community from the composer.
