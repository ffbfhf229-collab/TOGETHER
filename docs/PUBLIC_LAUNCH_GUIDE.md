# TOGETHER public launch guide (2026-12-18)

This guide covers what the owner still has to set up or decide before a public launch. It adds to
`STRIPE_SETUP_GUIDE.md` (payments) and `DEPLOY_RENDER.md` (hosting), and does not repeat them.
Nothing here has been deployed. Google has not indexed anything yet.

## 1. Plans

| Plan | Price | What it changes |
|---|---|---|
| FREE | €0 | The whole app. Labelled ads may appear while browsing (see 2). |
| PREMIUM | €2.99/month | More posting volume, profile extras, **no ads**. From age 18. |
| CLUB | €9.99/month per club | Tools for a verified club. It does not change the owner's own plan, so a CLUB owner on FREE can still see ads. |

PLUS and MASTER are legacy plans: they can't be bought, existing records are kept, and they are ad-free.
The server decides what a member gets from `users.plan`, which only Stripe webhooks or the owner console set.

## 2. Advertising

### How it works
- **First-party only.** TOGETHER serves the ads itself. There is no ad network, no ad cookie and no
  profiling. Images must be files hosted by TOGETHER (a path such as `/ads/example.webp`). Links must be
  `https://` and open with `rel="sponsored noopener noreferrer"`.
- **Where.** Only four placements exist: `feed`, `videos`, `friends` (Find Friends) and `search`. The
  database refuses any other placement, so there are never ads in chats, sign-in, security or account
  screens.
- **Who.** Only active FREE members. PREMIUM, PLUS and MASTER members get nothing: the API returns no ads
  and the database function `app.ad_serve` checks the plan again. Guests get nothing. Members under 18
  see only campaigns marked all-ages (`adults_only = false`).
- **Counting.** An impression counts when at least half the card is visible for one second, up to the
  campaign's daily cap per member. A click counts only after an impression, once per member, campaign and
  day. Per-member counts are deleted after 14 days by the daily maintenance job (`app.ad_prune()`), or
  with the account. Advertisers get totals only.
- **Default state.** Every placement starts **off** and every new campaign starts as a **draft**.
  Until the owner turns a placement on and starts a campaign, FREE members see no ads.

### Turning ads on (owner console, local only)
1. Start the owner console (`together-admin`), sign in with the password and the 2FA code, open **Ads**.
2. Create a campaign: advertiser, headline, text, https link, button text, optional self-hosted image
   path, placements, start and end date, daily cap, priority, all-ages or adults-only.
3. Mark it **Test** if it isn't a real advertiser. Test ads show "Test ad" and the line "This is a test
   placement, not a real advertiser." Do not run a test ad on a public site for long, and never present a
   test ad as a real advertiser.
4. Start the campaign, then switch on the placement(s). Each change asks for a reason and is written to
   the audit log.
5. The page shows impressions, clicks and click rate per campaign. It shows **no revenue**: TOGETHER does
   not process advertiser payments. Bill advertisers outside the app, and only with a written agreement.

### Before real advertisers
- A written agreement with each advertiser (content rules, no misleading claims, no age-restricted
  products for all-ages campaigns, payment terms).
- Your legal check of the privacy text (see 4) and of the legal basis for per-member frequency counts.
- **Future ad network.** The client only calls `/api/ads` and `/api/ads/track`, so a provider could be
  added behind `src/server/ads.ts`. Any third-party network would need a consent banner, a new privacy
  section, a CSP change and a policy-version bump first. None of that is set up.

## 3. Stripe: values still missing

Test mode only. The code reads these values from the environment and never invents Price IDs.

| Variable | Status |
|---|---|
| `STRIPE_SECRET_KEY` | Missing. Test key (`sk_test_…`) from Stripe → Developers → API keys. |
| `STRIPE_WEBHOOK_SECRET` | Missing. Created with the webhook endpoint `<origin>/api/stripe/webhook`. |
| `STRIPE_PRODUCT_PREMIUM` | Known: `prod_VpP9YJqJHnrvP9`. |
| `STRIPE_PRICE_PREMIUM_MONTHLY` | Missing. The €2.99/month Price ID (`price_…`) of that product. |
| `STRIPE_PRICE_PREMIUM_YEARLY` | Optional. Only if you create a yearly price. |
| `STRIPE_PRODUCT_CLUB` | Known: `prod_VpP9IYrhvi4Gli`. |
| `STRIPE_PRICE_CLUB_MONTHLY` | Missing. The €9.99/month Price ID of that product. |
| `STRIPE_PRICE_CLUB_YEARLY` | Optional. |
| `STRIPE_PORTAL_CONFIGURATION` | Optional. Customer portal configuration ID. |

Webhook events to subscribe to are listed in `STRIPE_SETUP_GUIDE.md` → "Webhook events used".
Two known gaps, by design for now:
- **Disputes.** `charge.dispute.*` events are not handled. If a payment is disputed, handle it in Stripe
  and cancel the subscription there. The `customer.subscription.deleted` event then moves the member back
  to FREE.
- **Refunds.** A refund doesn't cancel the subscription by itself. Cancel it in Stripe as well.

Live mode, payouts, taxes and business registration are the eligible adult account owner's
responsibility and need a separate explicit approval.

## 4. Legal checklist (owner to fill in; nothing here is invented)

| Item | Where it appears | Status |
|---|---|---|
| Operator name | Imprint, terms, privacy (`OPERATOR_NAME`) | Missing |
| Postal address | Imprint (`OPERATOR_ADDRESS`) | Missing |
| Contact e-mail | Imprint, privacy (`OPERATOR_EMAIL`) | Missing |
| Phone, representative, VAT ID | Imprint (`OPERATOR_PHONE`, `OPERATOR_REPRESENTATIVE`, `OPERATOR_VAT_ID`) | Optional; required for some operators |
| Privacy policy | `/legal/privacy` | Written; now includes an **Ads** section. Have it reviewed. |
| Terms | `/legal/terms` | Written; does not mention ads on FREE yet. Decide whether to add it. |
| Cookies | Privacy policy | Only necessary cookies; ads use none, so there is no banner. |
| Advertising disclosure | Ad cards say "Sponsored" or "Test ad" with the advertiser's name | Done in code |
| Age rules | 13+, teens separated, guardian consent by country, paid plans 18+ | Done in code; review per country |
| Policy version | `POLICY_VERSION` in `src/lib/constants.ts` (2026-12-14) | **Decide:** bumping it makes every member accept the updated privacy policy again |
| Payments | Stripe values (see 3) | Missing |

The imprint page shows a "not configured" notice until name, address and e-mail are set.

## 5. Search engines (SEO)

### What is in place
- Unique titles and descriptions with canonical URLs for `/`, `/download`, `/signup`, `/login` and every
  `/legal/…` page. The landing title is "TOGETHER: find friends, teammates, clubs and communities".
- Open Graph and Twitter cards, plus the generated preview image (`opengraph-image`).
- Structured data on the landing page: `WebSite`, `Organization`, `WebApplication` (the FREE offer
  always; PREMIUM only while it is on sale) and `FAQPage`.
- `robots.txt` allows only public pages and disallows `/api/`, the admin area and every member area,
  including profiles (`/u/`), posts, chats, settings, shop and dashboard. Every page in the member app also
  sends `noindex, nofollow`.
- `sitemap.xml` lists only the public pages.
- The landing page covers what TOGETHER is, finding friends, gaming teammates, clubs, communities, how it
  works, safety and plans.

Rankings can't be guaranteed. Indexing usually takes days to weeks after the site is live.

### Google Search Console (after the site is live on its final HTTPS address)
1. Open <https://search.google.com/search-console> and sign in with the owner's Google account.
2. **Add property.** With your own domain, pick **Domain** and add the DNS TXT record Google shows at
   your DNS host. On a `….onrender.com` address you can't add DNS records, so pick **URL prefix**, enter
   the exact origin, and choose **HTML tag**.
3. **HTML tag only:** copy only the `content="…"` value. Set it as `GOOGLE_SITE_VERIFICATION` in the Render
   environment, redeploy, then click **Verify**. The app adds the `google-site-verification` meta tag only
   when that variable is set.
4. **Sitemaps** → submit `sitemap.xml`.
5. **URL inspection** → enter the home page URL → **Test live URL**, then **Request indexing**. Do the same
   for `/download` and `/signup`.
6. Over the next weeks, check **Pages** (indexing) and **Performance** (queries such as "find friends
   online" or "find gaming teammates"). Only count a page as indexed once Search Console says so.
7. If you move to your own domain later, add it as a new property, keep the old one, and update
   `APP_URL` (it is built into `robots.txt` and `sitemap.xml`).

## 6. Deployment (Render Free, €0)

Follow `DEPLOY_RENDER.md`. In addition:
- Migrations `0031_ads.sql` and `0032_ad_prune.sql` are additive (new tables and functions, nothing
  dropped). `scripts/render-start.mjs` applies them, after the pending `0026`–`0030`, on the first start. Back up the Neon database first anyway.
- Optional new variable: `GOOGLE_SITE_VERIFICATION` (see 5).
- The owner console is **never** part of the public deployment. Ads are managed from the local console
  against the production database only after you decide to do so, with 2FA on.
- A deployment counts as done only once the real `https://` URL answers `/api/health` with status 200.

## 7. Tests for the ad system

- `npm run test:ads`: database rules (plans, ages, dates, caps, clicks, races, constraints, deletion).
- `npm run test:e2e`: API steps "ads: …", including PREMIUM bought through a Stripe test webhook and
  ads returning after cancellation.
- `together-admin`: `npm test` includes the "Ads" group (owner-only access, validation, audit log).
- `npm run release:check` runs all of them.
