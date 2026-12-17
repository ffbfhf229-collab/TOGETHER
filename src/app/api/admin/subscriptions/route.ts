import { z } from "zod";
import { handler } from "@/server/api";
import { planOffers, refForPrice, stripe, syncSubscription } from "@/server/billing";
import { audit } from "@/server/notify";
import { asSystem } from "@/server/db";
import { env } from "@/server/env";
import { notFound, badRequest } from "@/server/errors";

/** Admin only: subscriptions, customers, payments, revenue and the Stripe webhook log. */
export const GET = handler({ auth: "admin" }, async ({ db, query }) => {
  const status = query.get("status");
  const plan = query.get("plan");
  // Which plans can be sold here. No keys or ids are returned, only whether they are set.
  const offers = env.stripe.configured ? await planOffers().catch(() => null) : null;
  const config = {
    stripeKey: env.stripe.configured,
    mode: !env.stripe.configured ? null : env.stripe.secretKey.startsWith("sk_live_") ? "live" : "test",
    webhooks: env.stripe.webhooksConfigured,
    premium: { configured: env.stripe.planConfigured("premium"), monthly: Boolean(offers?.premium.month.available), yearly: Boolean(offers?.premium.year.available) },
    club: { configured: env.stripe.planConfigured("club"), monthly: Boolean(offers?.club.month.available), yearly: Boolean(offers?.club.year.available) },
  };
  // The webhook log is system data (RLS): read it as the system, for administrators only.
  const webhook = await asSystem(async (tx) => ({
    events: await tx`select id, type, object_id, outcome, livemode, processed_at from public.stripe_events order by processed_at desc limit 25`,
    failures: await tx`select id, type, object_id, error, attempts, first_failed_at, last_failed_at from public.stripe_event_failures
                         where resolved_at is null order by last_failed_at desc limit 25`,
    last24h: (await tx<{ n: number }[]>`select count(*)::int as n from public.stripe_events where processed_at > now() - interval '1 day'`)[0].n,
  }));
  return db(async (tx) => {
    const [overview] = await tx`
      select count(*) filter (where plan = 'premium' and status in ('active','trialing','past_due'))::int as premium,
             count(*) filter (where plan = 'club' and status in ('active','trialing','past_due'))::int as club,
             count(*) filter (where plan in ('plus','master') and status in ('active','trialing','past_due'))::int as legacy,
             count(*) filter (where status = 'past_due')::int as past_due,
             count(*) filter (where status in ('active','trialing') and cancel_at_period_end)::int as canceling,
             count(*) filter (where source = 'admin_grant' and status = 'active')::int as granted
        from public.subscriptions`;
    const [revenue] = await tx`
      select coalesce(sum(amount_cents - refunded_cents) filter (where status in ('paid','refunded') and created_at > now() - interval '30 days'), 0)::int as net_30d,
             coalesce(sum(amount_cents - refunded_cents) filter (where status in ('paid','refunded')), 0)::int as net_total,
             coalesce(sum(refunded_cents) filter (where created_at > now() - interval '30 days'), 0)::int as refunded_30d,
             count(*) filter (where status = 'failed' and created_at > now() - interval '30 days')::int as failed_30d,
             coalesce(sum(amount_cents - refunded_cents) filter (where status in ('paid','refunded') and kind = 'subscription' and plan = 'premium'), 0)::int as premium_total,
             coalesce(sum(amount_cents - refunded_cents) filter (where status in ('paid','refunded') and kind = 'subscription' and plan = 'club'), 0)::int as club_total,
             coalesce(sum(amount_cents - refunded_cents) filter (where status in ('paid','refunded') and kind = 'promotion'), 0)::int as promotion_total
        from public.payments`;
    const subscriptions = await tx`
      select s.id, s.plan, s.source, s.status, s.current_period_end, s.cancel_at_period_end, s.created_at, s.stripe_subscription_id, s.stripe_price_id, s.note,
             pr.nickname, u.email, u.plan as member_plan, u.stripe_customer_id is not null as has_customer, c.name as club_name
        from public.subscriptions s
        left join public.users u on u.id = s.user_id
        left join public.profiles pr on pr.user_id = s.user_id
        left join public.clubs c on c.id = s.club_id
       where (${status}::text is null or s.status = ${status}::text) and (${plan}::text is null or s.plan = ${plan}::text)
       order by s.created_at desc limit 200`;
    const payments = await tx`
      select p.id, p.kind, p.plan, p.amount_cents, p.refunded_cents, p.currency, p.status, p.description, p.created_at, pr.nickname
        from public.payments p left join public.profiles pr on pr.user_id = p.user_id
       order by p.created_at desc limit 100`;
    return {
      config,
      overview,
      revenue,
      webhook,
      subscriptions: subscriptions.map(({ stripe_price_id, ...x }) => ({ ...x, interval: refForPrice(stripe_price_id as string | null)?.interval ?? null })),
      payments,
    };
  });
});

const schema = z.object({ id: z.uuid(), action: z.enum(["cancel_now", "cancel_at_period_end", "resync"]) });

export const PATCH = handler({ auth: "admin", body: schema }, async ({ user, body }) => {
  const [row] = await asSystem((tx) => tx<{ stripe_subscription_id: string | null; source: string }[]>`
    select stripe_subscription_id, source from public.subscriptions where id = ${body.id}`);
  if (!row) throw notFound();
  if (row.source !== "stripe" || !row.stripe_subscription_id) throw badRequest("Granted plans are revoked on the member's page.");
  const s = stripe();
  const sub =
    body.action === "cancel_now" ? await s.subscriptions.cancel(row.stripe_subscription_id)
    : body.action === "cancel_at_period_end" ? await s.subscriptions.update(row.stripe_subscription_id, { cancel_at_period_end: true })
    : await s.subscriptions.retrieve(row.stripe_subscription_id);
  await syncSubscription(sub);
  await asSystem((tx) => audit(tx, user.id, `admin.subscription.${body.action}`, { type: "subscription", id: body.id }), user.id);
  return { ok: true };
});
