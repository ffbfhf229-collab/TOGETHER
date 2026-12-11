# STRIPE Setup Guide (TOGETHER)

This guide is for the Stripe account owner (authorized adult). The codebase is prepared for Stripe **test mode first**. Do **not** enable live payments until setup is complete and explicitly approved by the owner.

## What is implemented in code
- Stripe SDK server-side integration (`stripe` package).
- Stripe Checkout (subscriptions + one-time PROMOTE payments).
- Monthly and annual subscription checkout support (annual uses separate Stripe annual price IDs if configured; monthly price ID is used as fallback only when an annual ID is missing).
- Subscription plans supported by existing app model: Plus, Master, Club (Club is paid by club owner for an existing club).
- PROMOTE payments for posts (existing flow) and server/API support for activity/club/community promotion targets.
- Stripe webhooks with signature verification (`/api/stripe/webhook`).
- Idempotent webhook processing via `stripe_events` table.
- Payment/subscription status sync into existing DB tables (`subscriptions`, `payments`, `promotions`).
- Existing UI flows connected: Premium checkout, Settings billing portal/cancel-resume, post promotion checkout.
- Safe error handling (server-side validation, no frontend-trusted activation).

## What the owner must do in Stripe (Test Mode first)
1. Create/own a Stripe account (owner only). Complete any required Stripe verification/KYC in Stripe Dashboard.
2. In Stripe Dashboard, switch to **Test mode**.
3. Create Products/Prices (EUR, recurring):
   - Plus (monthly) and Plus (yearly)
   - Master (monthly) and Master (yearly)
   - Club (monthly) and Club (yearly)
4. Copy the Price IDs (`price_...`) into `.env.local`:
   - `STRIPE_PRICE_PLUS`, `STRIPE_PRICE_MASTER`, `STRIPE_PRICE_CLUB`
   - `STRIPE_PRICE_PLUS_ANNUAL`, `STRIPE_PRICE_MASTER_ANNUAL`, `STRIPE_PRICE_CLUB_ANNUAL` (recommended)
5. Copy API keys (Test mode) into `.env.local`:
   - `STRIPE_SECRET_KEY=sk_test_...`
   - `NEXT_PUBLIC_APP_URL=http://localhost:3000` (or your real URL)
6. Configure webhook endpoint (local test):
   - Install Stripe CLI and login.
   - Run: `stripe listen --forward-to localhost:3000/api/stripe/webhook`
   - Copy the printed `whsec_...` to `STRIPE_WEBHOOK_SECRET`.
7. (Optional) Create Stripe Customer Portal configuration and set `STRIPE_PORTAL_CONFIGURATION`.
8. Start app and test using Stripe test cards only (no real cards).

## Webhook events used
- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.expired`
- `checkout.session.async_payment_failed`
- `customer.subscription.created/updated/deleted/paused/resumed`
- `invoice.paid` / `invoice.payment_succeeded`
- `invoice.payment_failed`
- `charge.refunded`

Webhook endpoint:
- `POST /api/stripe/webhook`
- Uses raw request body + `stripe-signature` header for verification.
- Ignores duplicate events (idempotent).

## Live mode (owner action required, only after explicit approval)
1. Complete business/banking/tax verification in Stripe Dashboard (owner).
2. Create live products/prices (or copy setup) and set live `price_...` IDs.
3. Set live `STRIPE_SECRET_KEY` (`sk_live_...`) in secure environment variables (never commit).
4. Create a live webhook endpoint to `https://YOUR_DOMAIN/api/stripe/webhook` and set live `STRIPE_WEBHOOK_SECRET`.
5. Verify domain/HTTPS and production `NEXT_PUBLIC_APP_URL`.
6. Run a final smoke test in test mode, then owner explicitly approves go-live.
7. Only after approval, switch env vars to live values and redeploy.

## Security notes
- Never put Stripe secret keys in frontend code, git, or logs.
- Webhook signature verification is required and implemented.
- Payment activation is webhook/server-confirmed; frontend redirect is not trusted.
- Keep test/live keys and price IDs separate.

## Taxes / legal (owner responsibility)
- This code does **not** claim legal/tax compliance.
- Stripe Tax is **not** enabled automatically by this code.
- Owner should review Stripe Tax/VAT/invoice requirements for Germany/EU business setup with qualified advisors.
