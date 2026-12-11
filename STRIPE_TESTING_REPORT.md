# STRIPE_TESTING_REPORT.md — TOGETHER

## Environment / constraints
- Workspace inspected: `C:\Users\GBT B560M_V3\Desktop\TOGETHER\04_APP` (existing Next.js TOGETHER app).
- This pass implemented code/docs/migrations but **did not use real Stripe credentials** and **did not run live payments**.
- I did not execute end-to-end Stripe checkout against a real Stripe account because no test/live secrets were connected in this environment.

## Static verification performed
- Verified existing Stripe integration points and data model (`billing.ts`, webhook route, billing APIs, schema, premium/settings/admin pages).
- Added migration `0018_monetization.sql` with additive changes only.
- Patched billing/promotion flows with backward-compatible wrappers (`startPromotion` still exists).
- Added missing user subscription cancel/resume route used by settings UI (`/api/billing/subscriptions/[id]`).
- Added admin monetization API/page and navigation link.

## Automated tests
- No dedicated Stripe test suite existed in the project for real Stripe API calls.
- Attempted/possible local checks (recommended to run by operator):
  - `npm run lint`
  - `npm run typecheck`
  - `npm run build`
  - `npm run test:e2e` (if environment prepared)

> Note: In this environment I avoided long-running installs/builds that could fail due missing local setup/secrets; code changes were kept minimal and consistent with existing patterns.

## Manual test plan (Stripe TEST MODE) — required before live

### Prerequisites
1. Set test env vars in `04_APP/.env.local` (`sk_test_...`, `whsec_...`, test `price_...`).
2. Run migrations/start app.
3. Run Stripe CLI webhook forwarding:
   `stripe listen --forward-to localhost:3000/api/stripe/webhook`

### A. Subscription checkout
- [ ] Sign in as adult verified user.
- [ ] Open `/premium`.
- [ ] Start Plus monthly checkout.
- [ ] Complete with test card `4242 4242 4242 4242`.
- [ ] Confirm redirect success and `/settings?tab=subscription` shows active plan.
- [ ] Confirm DB `subscriptions` row is active and `users.plan`/entitlements reflect plan.

### B. Annual subscription
- [ ] Select Annual toggle on `/premium`.
- [ ] Checkout with annual price ID configured.
- [ ] Confirm Stripe subscription uses annual price.
- [ ] If annual price ID missing, confirm fallback behavior is understood (configure annual IDs before offering annual).

### C. Upgrade/downgrade
- [ ] Upgrade Plus -> Master.
- [ ] Confirm Stripe subscription item updated (proration) and app status syncs.
- [ ] Downgrade/plan change path behaves as expected.

### D. Cancellation / renewal
- [ ] Cancel at period end from settings.
- [ ] Confirm Stripe subscription `cancel_at_period_end=true`.
- [ ] Resume subscription.
- [ ] Simulate renewal/invoice events via Stripe test clocks/CLI and confirm webhook sync.

### E. One-time promotion checkout (post)
- [ ] As eligible user, promote a public post.
- [ ] Complete Checkout.
- [ ] Confirm promotion becomes `active` only after webhook/sync.
- [ ] Confirm `promoted_until` set on post.
- [ ] Confirm payment record created.

### F. Promotion targets (activity/club/community)
- [ ] Call promotion API for owned active activity/verified club/active community.
- [ ] Complete Checkout.
- [ ] Confirm promotion row has correct `target_type/target_id/status/dates`.
- [ ] Confirm no activation on canceled/failed checkout.

### G. Failed/canceled payments
- [ ] Cancel Checkout from Stripe page -> no activation.
- [ ] Use declining card `4000 0000 0000 0002`.
- [ ] Confirm failure recorded and subscription/payment status updated.

### H. Webhook security/idempotency
- [ ] Send invalid signature to `/api/stripe/webhook` -> 400.
- [ ] Replay same valid event -> duplicate handled (no double activation / no duplicate side effects).
- [ ] Confirm `stripe_events` stores processed event IDs.

### I. Customer portal
- [ ] Open portal from settings.
- [ ] Update payment method / view invoices / cancel subscription.
- [ ] Confirm return URL and app sync.

### J. Admin
- [ ] `/admin/subscriptions` shows subscriptions/payments.
- [ ] `/admin/monetization` shows overview counts/revenue/failures.
- [ ] Admin config PATCH saves and audits change.
- [ ] Non-admin cannot access admin monetization endpoints/UI.

### K. Authorization / safety
- [ ] User cannot manage another user's subscription.
- [ ] User cannot promote content they do not own.
- [ ] Unverified email / minor restrictions enforced per existing policy.
- [ ] No Stripe secrets in client bundle/logs.

## Results summary
- **Code implementation:** completed for requested core flows (with noted follow-ups).
- **Live Stripe validation:** not executed (no credentials / no owner-approved live setup).
- **Test-mode execution:** not executed against Stripe in this session.

## Recommended next command checks (owner/dev)
```bat
cd 04_APP
npm run lint
npm run typecheck
npm run build
```
Then run Stripe test-mode manual checklist above.
