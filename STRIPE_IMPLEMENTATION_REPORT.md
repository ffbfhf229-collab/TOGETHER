# STRIPE Implementation Report (TOGETHER)

## Scope (this pass)
Focused only on Stripe integration in the existing TOGETHER app (`04_APP`) and rollback of my previous overreaching changes.

## Rolled back (my previous changes removed/simplified)
- Removed unnecessary admin monetization page and API: `src/app/(app)/admin/monetization/page.tsx`, `src/app/api/admin/monetization/route.ts`.
- Removed admin nav link to that page in `src/components/admin.tsx`.
- Removed unnecessary monetization config modules: `src/server/monetization.ts`, `src/lib/monetization.ts`.
- Removed unnecessary promotions list endpoint: `src/app/api/billing/promotions/route.ts`.
- Simplified `db/migrations/0018_monetization.sql` to only the minimal additive promotion-target schema needed for PROMOTE targets (removed monetization_config/audit tables).
- Simplified `src/server/billing.ts` to remove DB-config dependency and use existing price constants (`PROMOTION_PRICES`, `MASTER_PROMOTION_DISCOUNT`) while keeping required Stripe features.

## Files changed for Stripe integration (kept)
- `src/server/billing.ts`
  - Stripe Checkout subscriptions (monthly/yearly interval support via price ID selection).
  - Stripe customer creation (idempotent key).
  - Subscription sync (`syncSubscription`, `syncCustomer`) and invoice recording.
  - Webhook event handling with idempotency guard (`stripe_events`).
  - Promotion checkout/activation for `post` and server/API support for `activity`, `club`, `community` targets.
  - Stripe Customer Portal session creation.
  - Cancel/resume subscription (`cancel_at_period_end`) for existing settings UI.
  - Safe guards: server-side auth checks, email verified + 18+ payment guard, no frontend-trusted activation.
- `src/server/env.ts`
  - Added optional annual Stripe price env vars (`STRIPE_PRICE_PLUS_ANNUAL`, `STRIPE_PRICE_MASTER_ANNUAL`, `STRIPE_PRICE_CLUB_ANNUAL`).
- `src/app/api/billing/checkout/route.ts`
  - Accepts optional `interval` (`month|year`) for subscription checkout.
- `src/app/api/billing/promote/route.ts`
  - Supports promotion target type/id (`post|activity|club|community`) with backward-compatible `postId`.
- `src/app/api/billing/subscriptions/[id]/route.ts`
  - Backs existing settings subscription cancel/resume action (Stripe `cancel_at_period_end`).
- `src/app/(app)/premium/view.tsx`
  - Minimal monthly/annual selector added (no redesign) to support required annual subscriptions.
- `db/migrations/0018_monetization.sql`
  - Minimal additive migration for generic promotion targets (keeps post data; no destructive changes).
- `.env.example`
  - Stripe env var names (test/live-compatible names, no secrets) including annual price IDs.
- `STRIPE_SETUP_GUIDE.md`, `STRIPE_TESTING_REPORT.md`
  - Owner setup and test checklist.

## Existing Stripe/app code reused (not replaced)
- Existing webhook route: `src/app/api/stripe/webhook/route.ts` (raw body + signature verification) kept.
- Existing billing routes/pages: `billing/route.ts`, `billing/portal/route.ts`, `billing/sync/route.ts`, premium success page, settings billing UI.
- Existing DB base tables: `subscriptions`, `payments`, `promotions`, `stripe_events` (from prior migrations) reused.

## What works now (code-level)
- Server-side Stripe Checkout session creation for subscriptions and promotions.
- Webhook signature verification and idempotent event processing.
- Subscription/payment/promotion DB persistence and status sync logic.
- Existing settings cancel/resume button has matching API route.
- Monthly/annual subscription selection in Premium UI (requires annual Stripe price IDs configured for true annual plans).

## What still requires owner setup / manual testing
- Stripe account owner actions (test/live keys, webhook secrets, price IDs, portal config).
- Real Stripe TEST MODE end-to-end execution in a running app with valid env vars.
- Migration execution in target DB (`npm run db:migrate`).
- Optional UI buttons for promoting activities/clubs/communities (backend/API support exists; no existing buttons were added to avoid UI changes).

## Important constraints respected
- No full git reset / no deletion of unrelated project files.
- No redesign of existing app UI.
- No fake/demo payment bypass.
- No Stripe secrets added to repo.
- No claim that real payments work without owner setup + testing.
