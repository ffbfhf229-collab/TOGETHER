import { handler } from "@/server/api";
import { billingConfigured, planOffers, promotionQuote, refForPrice } from "@/server/billing";
import { PLANS, PROMOTION_PRICES } from "@/lib/constants";

export const GET = handler({ auth: "user" }, async ({ user, db }) => {
  const data = await db(async (tx) => {
    const subscriptions = await tx<{
      id: string; plan: string; club_id: string | null; club_name: string | null; club_slug: string | null; source: string; status: string;
      current_period_end: Date | null; cancel_at_period_end: boolean; created_at: Date; stripe_price_id: string | null;
    }[]>`
      select s.id, s.plan, s.stripe_price_id, s.club_id, c.name as club_name, c.slug as club_slug, s.source, s.status, s.current_period_end, s.cancel_at_period_end, s.created_at
        from public.subscriptions s left join public.clubs c on c.id = s.club_id
       where s.user_id = ${user.id}
       order by (s.status in ('active', 'trialing', 'past_due')) desc, s.created_at desc
       limit 20`;
    const payments = await tx<{ id: string; kind: string; plan: string | null; amount_cents: number; refunded_cents: number; currency: string; status: string; description: string; created_at: Date }[]>`
      select id, kind, plan, amount_cents, refunded_cents, currency, status, description, created_at from public.payments
       where user_id = ${user.id} order by created_at desc limit 24`;
    const clubs = await tx<{ id: string; slug: string; name: string; status: string; plan_active: boolean }[]>`
      select id, slug, name, status, plan_active from public.clubs where owner_id = ${user.id} order by created_at`;
    return { subscriptions, payments, clubs };
  });
  const quote = await promotionQuote(user, 1);
  return {
    configured: billingConfigured(),
    // Per plan and interval: can it be bought here, and at which amount (from Stripe once configured).
    offers: await planOffers(),
    plan: user.plan,
    canPay: !user.isMinor && user.emailVerified,
    payBlocker: user.isMinor ? "Payments are available from age 18." : !user.emailVerified ? "Confirm your e-mail address to subscribe." : null,
    plans: PLANS,
    promotionPrices: PROMOTION_PRICES,
    promotionDiscount: quote.discount,
    freePromotionAvailable: quote.freeAvailable,
    subscriptions: data.subscriptions.map((s) => ({
      id: s.id, plan: s.plan, club: s.club_id ? { id: s.club_id, name: s.club_name, slug: s.club_slug } : null, source: s.source, status: s.status,
      interval: refForPrice(s.stripe_price_id)?.interval ?? null,
      currentPeriodEnd: s.current_period_end?.toISOString() ?? null, cancelAtPeriodEnd: s.cancel_at_period_end, createdAt: s.created_at.toISOString(),
    })),
    payments: data.payments.map((p) => ({ ...p, amountCents: p.amount_cents, refundedCents: p.refunded_cents, createdAt: p.created_at.toISOString(), amount_cents: undefined, refunded_cents: undefined, created_at: undefined })),
    clubs: data.clubs.map((c) => ({ id: c.id, slug: c.slug, name: c.name, status: c.status, planActive: c.plan_active })),
  };
});
