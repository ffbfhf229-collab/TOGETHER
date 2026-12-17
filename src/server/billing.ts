import "server-only";
import Stripe from "stripe";
import { env } from "./env";
import { asSystem, type Tx } from "./db";
import { ApiError, badRequest, forbidden, notFound, conflict } from "./errors";
import { notify, audit } from "./notify";
import type { SessionUser } from "./auth";
import {
  PLANS, PROMOTION_PRICES, entitlements, planName,
  type BillingInterval, type IntervalOffer, type PaidPlan, type PlanOffer, type PlanOffers, type SubscriptionPlan,
} from "@/lib/plans";

/**
 * Stripe integration: Checkout for the TOGETHER PREMIUM and TOGETHER CLUB
 * subscriptions and for promotions, the customer portal, webhooks (the source
 * of truth) and an on-demand sync so a local install without a public webhook
 * URL still shows the right plan after payment. Card data never touches this
 * server. FREE needs none of this: without Stripe keys every member is on FREE
 * and paid checkout is simply off.
 *
 * Plans and display prices: src/lib/plans.ts. Stripe Product and Price IDs:
 * environment (src/server/env.ts → stripe).
 */

let client: Stripe | null = null;

/** The Stripe API can be used (a secret key is set). */
export const billingConfigured = () => env.stripe.configured;

export function stripe(): Stripe {
  if (!env.stripe.configured) {
    throw new ApiError(
      503,
      "billing_unavailable",
      "Payments aren't set up on this server yet. The operator needs to add the Stripe keys (docs/PREMIUM_AND_LAUNCH_REPORT.md).",
    );
  }
  if (!client) {
    const testApi = env.stripe.testApi;
    client = new Stripe(env.stripe.secretKey, {
      appInfo: { name: "TOGETHER", version: "1.0.0" },
      maxNetworkRetries: testApi ? 0 : 2,
      ...(testApi ? { protocol: "http" as const, host: testApi.hostname, port: testApi.port } : {}),
    });
  }
  return client;
}

const idOf = (v: string | { id: string } | null | undefined) => (v ? (typeof v === "string" ? v : v.id) : null);

// ─── Price catalog ──────────────────────────────────────────────────────────

type PriceRef = { plan: SubscriptionPlan; interval: BillingInterval };

const productOf = (plan: PaidPlan) => (plan === "premium" ? env.stripe.productPremium : env.stripe.productClub);

/** Price id for a paid plan and interval, from the environment. */
function priceIdFor(plan: PaidPlan, interval: BillingInterval): string {
  if (plan === "premium") return interval === "year" ? env.stripe.pricePremiumYearly : env.stripe.pricePremiumMonthly;
  return interval === "year" ? env.stripe.priceClubYearly : env.stripe.priceClubMonthly;
}

/** Every Price this server knows, current and legacy. */
function priceCatalog(): Map<string, PriceRef> {
  const m = new Map<string, PriceRef>();
  const add = (id: string, plan: SubscriptionPlan, interval: BillingInterval) => {
    if (id && !m.has(id)) m.set(id, { plan, interval });
  };
  add(env.stripe.pricePremiumMonthly, "premium", "month");
  add(env.stripe.pricePremiumYearly, "premium", "year");
  add(env.stripe.priceClubMonthly, "club", "month");
  add(env.stripe.priceClubYearly, "club", "year");
  const [legacyClub, legacyClubYear] = env.stripe.legacyClubPrices;
  add(legacyClub, "club", "month");
  add(legacyClubYear, "club", "year");
  add(env.stripe.pricePlus, "plus", "month");
  add(env.stripe.pricePlusAnnual, "plus", "year");
  add(env.stripe.priceMaster, "master", "month");
  add(env.stripe.priceMasterAnnual, "master", "year");
  return m;
}

/**
 * What a Stripe Price entitles to. Known Price ids first; otherwise a Price of
 * the configured PREMIUM or CLUB Product (so members on an older Price keep
 * their plan after the operator switches to a new Price). Never metadata:
 * an unrelated product in the same Stripe account grants nothing.
 */
export function refForPrice(price: { id?: string | null; product?: string | { id: string } | null; recurring?: { interval?: string } | null } | string | null | undefined): PriceRef | null {
  if (!price) return null;
  const id = typeof price === "string" ? price : price.id ?? null;
  const known = id ? priceCatalog().get(id) : undefined;
  if (known) return known;
  if (typeof price === "string") return null;
  const product = idOf(price.product ?? null);
  const interval: BillingInterval = price.recurring?.interval === "year" ? "year" : "month";
  if (product && product === env.stripe.productPremium) return { plan: "premium", interval };
  if (product && product === env.stripe.productClub) return { plan: "club", interval };
  return null;
}

export const planForPrice = (priceId: string | null | undefined) => refForPrice(priceId)?.plan ?? null;

// ─── Offers (what can be bought, at which price) ────────────────────────────

let offerCache: { at: number; ttl: number; value: PlanOffers } | null = null;

const displayCents = (plan: PaidPlan, interval: BillingInterval) =>
  env.stripe.displayCents(plan, interval) ?? (interval === "month" ? PLANS[plan].monthlyCents : PLANS[plan].yearlyCents);

async function offerFor(plan: PaidPlan): Promise<{ offer: PlanOffer; complete: boolean }> {
  const offer: PlanOffer = {
    plan,
    available: false,
    currency: "eur",
    month: { available: false, cents: displayCents(plan, "month") },
    year: { available: false, cents: displayCents(plan, "year") },
  };
  let complete = true;
  if (!env.stripe.planConfigured(plan)) return { offer, complete };
  const product = productOf(plan);
  for (const interval of ["month", "year"] as const) {
    const id = priceIdFor(plan, interval);
    if (!id) continue;
    try {
      const p = await stripe().prices.retrieve(id);
      const ok = p.active && p.type === "recurring" && p.recurring?.interval === interval && (p.recurring?.interval_count ?? 1) === 1
        && typeof p.unit_amount === "number" && p.unit_amount > 0 && idOf(p.product as string | { id: string }) === product;
      if (ok) {
        offer[interval] = { available: true, cents: p.unit_amount } satisfies IntervalOffer;
        offer.currency = p.currency;
      } else {
        console.warn(`[billing] ${plan} ${interval}ly price ${id} is not an active ${interval}ly recurring price of product ${product}; that checkout stays off`);
      }
    } catch (e) {
      complete = false;
      console.warn(`[billing] could not read the ${plan} ${interval}ly price ${id}: ${e instanceof Error ? e.message : e}; that checkout stays off for now`);
    }
  }
  offer.available = offer.month.available || offer.year.available;
  return { offer, complete };
}

/**
 * The paid plans, with the amounts Stripe will charge. A plan's checkout is on
 * only when its Product and Price ids are set AND each Price is confirmed in
 * Stripe (active, recurring with the right interval, of that Product). Cached
 * for 10 minutes (1 minute after Stripe couldn't be reached).
 */
export async function planOffers(): Promise<PlanOffers> {
  if (offerCache && Date.now() - offerCache.at < offerCache.ttl) return offerCache.value;
  const [premium, club] = await Promise.all([offerFor("premium"), offerFor("club")]);
  const value = { premium: premium.offer, club: club.offer };
  offerCache = { at: Date.now(), ttl: premium.complete && club.complete ? 10 * 60_000 : 60_000, value };
  return value;
}

/** Tests and the admin page: forget cached offers so a changed configuration shows at once. */
export function resetOfferCache() {
  offerCache = null;
}

function priceFor(plan: PaidPlan, interval: BillingInterval, offers: PlanOffers): string {
  const id = priceIdFor(plan, interval);
  if (!id || !offers[plan][interval].available) {
    // Never fall back to the other interval: the member chose (and was shown) this one.
    throw badRequest(interval === "year"
      ? "Yearly billing isn't available for this plan yet. Please choose monthly."
      : "Monthly billing isn't available for this plan right now.");
  }
  return id;
}

function assertCanPay(user: SessionUser) {
  if (user.isMinor) throw forbidden("Payments are available from age 18.");
  if (!user.emailVerified) throw forbidden("Please confirm your e-mail address before you subscribe.");
}

/** The member's Stripe customer, created on first use. */
export async function ensureCustomer(user: SessionUser): Promise<string> {
  const [row] = await asSystem((tx) => tx<{ stripe_customer_id: string | null }[]>`select stripe_customer_id from public.users where id = ${user.id}`);
  if (row?.stripe_customer_id) return row.stripe_customer_id;
  const customer = await stripe().customers.create(
    { email: user.email, name: user.nickname, metadata: { user_id: user.id } },
    { idempotencyKey: `together-customer-${user.id}` },
  );
  await asSystem((tx) => tx`update public.users set stripe_customer_id = ${customer.id} where id = ${user.id} and stripe_customer_id is null`);
  return customer.id;
}

async function userForCustomer(tx: Tx, customerId: string | null): Promise<string | null> {
  if (!customerId) return null;
  const [u] = await tx<{ id: string }[]>`select id from public.users where stripe_customer_id = ${customerId}`;
  return u?.id ?? null;
}

function periodEnd(sub: Stripe.Subscription): Date | null {
  const legacy = (sub as unknown as { current_period_end?: number }).current_period_end;
  const fromItems = sub.items?.data?.map((i) => (i as unknown as { current_period_end?: number }).current_period_end ?? 0) ?? [];
  const ts = Math.max(legacy ?? 0, ...fromItems, 0);
  return ts ? new Date(ts * 1000) : null;
}

/** The first item of a subscription that is one of our plans. */
function planItem(sub: Stripe.Subscription): { priceId: string | null; ref: PriceRef | null } {
  for (const item of sub.items?.data ?? []) {
    const ref = refForPrice(item.price as unknown as Parameters<typeof refForPrice>[0]);
    if (ref) return { priceId: item.price?.id ?? null, ref };
  }
  return { priceId: sub.items?.data?.[0]?.price?.id ?? null, ref: null };
}

/**
 * Writes a Stripe subscription into our table. Idempotent. Whether it grants
 * anything is decided by the database from the Stripe status (active,
 * trialing, or past_due while Stripe retries a renewal): an 'incomplete'
 * subscription, whose first payment hasn't gone through, grants nothing.
 */
export async function syncSubscription(sub: Stripe.Subscription) {
  const { priceId, ref } = planItem(sub);
  if (!ref) {
    console.warn(`[billing] subscription ${sub.id} has an unknown price ${priceId}; ignored`);
    return;
  }
  const plan = ref.plan;
  await asSystem(async (tx) => {
    // Stripe can deliver several events about one subscription at once: handle them one after
    // another, so "did the status change?" (and the notification) is decided only once.
    await tx`select pg_advisory_xact_lock(hashtextextended(${`stripe-sub:${sub.id}`}, 0))`;
    const userId = (await userForCustomer(tx, idOf(sub.customer))) || sub.metadata?.user_id || null;
    if (!userId) {
      console.warn(`[billing] no member for subscription ${sub.id}`);
      return;
    }
    const [before] = await tx<{ status: string; plan: string; club_id: string | null }[]>`
      select status, plan, club_id from public.subscriptions where stripe_subscription_id = ${sub.id}`;
    const clubId = plan === "club" ? sub.metadata?.club_id || before?.club_id || null : null;
    if (plan === "club" && !clubId) {
      console.warn(`[billing] club subscription ${sub.id} without club_id`);
      return;
    }
    const cancelAtEnd = sub.cancel_at_period_end || Boolean(sub.cancel_at);
    await tx`
      insert into public.subscriptions (user_id, plan, club_id, source, status, stripe_subscription_id, stripe_price_id,
                                        current_period_end, cancel_at_period_end, canceled_at)
      values (${userId}, ${plan}, ${clubId}, 'stripe', ${sub.status}, ${sub.id}, ${priceId}, ${periodEnd(sub)},
              ${cancelAtEnd}, ${sub.canceled_at ? new Date(sub.canceled_at * 1000) : null})
      on conflict (stripe_subscription_id) do update
        set plan = excluded.plan, club_id = excluded.club_id, status = excluded.status, stripe_price_id = excluded.stripe_price_id,
            current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end,
            canceled_at = excluded.canceled_at`;
    const changed = !before || before.status !== sub.status || before.plan !== plan;
    if (changed) {
      const active = ["active", "trialing"].includes(sub.status);
      await notify(tx, {
        userId,
        type: "subscription",
        entityType: plan === "club" ? "club" : "subscription",
        entityId: clubId,
        data: { plan, status: sub.status, active, ...(before && before.plan !== plan ? { from: before.plan } : {}) },
      });
      await audit(tx, null, "billing.subscription", { type: "user", id: userId }, { plan, status: sub.status, stripe: sub.id, ...(before ? { before: before.status, beforePlan: before.plan } : {}) });
    }
  });
}

/** Re-reads every subscription of a customer from Stripe. */
export async function syncCustomer(customerId: string) {
  const list = await stripe().subscriptions.list({ customer: customerId, status: "all", limit: 20 });
  for (const sub of list.data) await syncSubscription(sub);
}

function invoiceSubscriptionId(inv: Stripe.Invoice): string | null {
  const parent = (inv as unknown as { parent?: { subscription_details?: { subscription?: string | { id: string } } } }).parent;
  const fromParent = idOf(parent?.subscription_details?.subscription ?? null);
  const legacy = idOf((inv as unknown as { subscription?: string | { id: string } }).subscription ?? null);
  return fromParent ?? legacy;
}

type InvoiceLine = {
  amount?: number;
  period?: { start: number; end: number };
  price?: { id?: string; product?: string | { id: string } | null; recurring?: { interval?: string } | null } | null;
  pricing?: { price_details?: { price?: string | { id: string }; product?: string | { id: string } } } | null;
};

/** Plan and interval of an invoice line, from its Price (or that Price's Product). */
function lineRef(line: InvoiceLine): { priceId: string | null; ref: PriceRef | null } {
  const priceId = idOf(line.pricing?.price_details?.price ?? null) ?? line.price?.id ?? null;
  const product = idOf(line.pricing?.price_details?.product ?? null) ?? idOf(line.price?.product ?? null);
  return { priceId, ref: refForPrice({ id: priceId, product, recurring: line.price?.recurring ?? null }) };
}

export async function recordInvoice(inv: Stripe.Invoice, status: "paid" | "failed") {
  if (!inv.id) return;
  const subId = invoiceSubscriptionId(inv);
  await asSystem(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`stripe-invoice:${inv.id}`}, 0))`;
    const [previous] = await tx<{ status: string }[]>`select status from public.payments where stripe_invoice_id = ${inv.id}`;
    const [sub] = subId
      ? await tx<{ user_id: string; plan: string }[]>`select user_id, plan from public.subscriptions where stripe_subscription_id = ${subId}`
      : [];
    const userId = sub?.user_id ?? (await userForCustomer(tx, idOf(inv.customer)));
    const amount = status === "paid" ? inv.amount_paid : inv.amount_due;
    const lines = (inv.lines?.data ?? []) as unknown as InvoiceLine[];
    const plan = sub?.plan ?? lines.map((l) => lineRef(l).ref?.plan).find(Boolean) ?? null;
    await tx`
      insert into public.payments (user_id, kind, plan, amount_cents, currency, status, description, stripe_invoice_id)
      values (${userId}, 'subscription', ${plan}, ${amount}, ${inv.currency ?? "eur"}, ${status},
              ${plan ? `${planName(plan)} subscription` : "Subscription"}, ${inv.id})
      on conflict (stripe_invoice_id) do update
         -- A late repeat of "paid" must not undo a refund that was already recorded,
         -- and a late "failed" must not undo a payment that went through on retry.
         set status = case when payments.status in ('refunded') then payments.status
                           when payments.status = 'paid' and excluded.status = 'failed' then payments.status
                           else excluded.status end,
             amount_cents = case when payments.status = 'paid' and excluded.status = 'failed' then payments.amount_cents else excluded.amount_cents end`;
    if (status === "failed" && userId && previous?.status !== "failed" && previous?.status !== "paid") {
      await notify(tx, { userId, type: "payment_failed", entityType: "subscription", data: { plan, amount } });
      await audit(tx, null, "billing.payment_failed", { type: "user", id: userId }, { plan, amount, invoice: inv.id });
    }
  });
  if (subId) {
    const sub = await stripe().subscriptions.retrieve(subId);
    await syncSubscription(sub);
    if (status === "paid") await rewardPaidInvoice(inv, subId);
  }
}

type PaidPeriod = { plan: SubscriptionPlan; interval: BillingInterval; start: Date; end: Date };

/**
 * The plan period an invoice paid for, read from its own lines: the latest
 * period with one of our plans. Proration credits and unrelated products are
 * ignored.
 */
export function paidPeriod(inv: Stripe.Invoice): PaidPeriod | null {
  let best: PaidPeriod | null = null;
  for (const raw of inv.lines?.data ?? []) {
    const line = raw as unknown as InvoiceLine;
    const { ref } = lineRef(line);
    if (!ref || (line.amount ?? 0) <= 0 || !line.period || line.period.end <= line.period.start) continue;
    const end = new Date(line.period.end * 1000);
    if (!best || end > best.end) best = { plan: ref.plan, interval: ref.interval, start: new Date(line.period.start * 1000), end };
  }
  return best;
}

/**
 * TOGETHER Coins for a paid subscription period. Runs only for invoices from a
 * signature-checked webhook, and only when money was actually received: trials,
 * 100 % discounts, failed payments and the browser's "success" page pay nothing.
 * The database function allows one reward per invoice and at most the plan's
 * amount per billing period, so repeated deliveries change nothing.
 */
async function rewardPaidInvoice(inv: Stripe.Invoice, subId: string) {
  if (!inv.id || inv.amount_paid <= 0) return;
  const period = paidPeriod(inv);
  if (!period) return;
  await asSystem(async (tx) => {
    const [sub] = await tx<{ user_id: string }[]>`
      select s.user_id from public.subscriptions s join public.users u on u.id = s.user_id
       where s.stripe_subscription_id = ${subId} and u.status <> 'deleted'`;
    if (!sub) return;
    const [row] = await tx<{ coins: number }[]>`
      select app.grant_subscription_coins(${sub.user_id}, ${subId}, ${inv.id!}, ${period.plan}, ${period.interval}, ${period.start}, ${period.end}) as coins`;
    if (row.coins > 0) {
      await notify(tx, { userId: sub.user_id, type: "coins_reward", entityType: "coins", data: { coins: row.coins, plan: period.plan } });
    }
  });
}

/** Invoices a payment belongs to. Subscription charges only carry the payment, so Stripe is asked for the link. */
async function invoicesOfCharge(charge: Stripe.Charge, paymentIntent: string | null): Promise<string[]> {
  const legacy = idOf((charge as unknown as { invoice?: string | { id: string } | null }).invoice ?? null);
  if (legacy) return [legacy];
  if (!paymentIntent) return [];
  const list = await stripe().invoicePayments.list({ payment: { type: "payment_intent", payment_intent: paymentIntent }, limit: 10 });
  return list.data.map((p) => idOf(p.invoice as string | { id: string } | null)).filter((id): id is string => Boolean(id));
}

/**
 * A refund: records the refunded amount on the payment. A full refund marks
 * the payment as refunded and takes back the Coins that came with it. A
 * refund alone doesn't end a plan: that follows the subscription's status
 * (cancel it in the admin's Subscriptions page or the Stripe Dashboard).
 */
async function handleRefund(charge: Stripe.Charge) {
  const refunded = charge.amount_refunded ?? 0;
  if (refunded <= 0) return;
  const full = charge.refunded || refunded >= charge.amount;
  const pi = idOf(charge.payment_intent as string | { id: string } | null);
  if (pi) {
    await asSystem((tx) => tx`
      update public.payments set refunded_cents = greatest(refunded_cents, ${refunded}),
             status = case when ${full} then 'refunded' else status end, stripe_charge_id = coalesce(stripe_charge_id, ${charge.id})
       where stripe_payment_intent_id = ${pi}`);
  }
  for (const invoiceId of await invoicesOfCharge(charge, pi)) {
    await asSystem(async (tx) => {
      const [p] = await tx<{ user_id: string | null }[]>`
        update public.payments set refunded_cents = greatest(refunded_cents, ${refunded}),
               status = case when ${full} then 'refunded' else status end,
               stripe_payment_intent_id = coalesce(stripe_payment_intent_id, ${pi}), stripe_charge_id = ${charge.id}
         where stripe_invoice_id = ${invoiceId} returning user_id`;
      if (!full) return; // partial refunds keep the plan and its Coins
      const [row] = await tx<{ coins: number }[]>`select app.reverse_subscription_coins(${invoiceId}) as coins`;
      if (p?.user_id && row.coins > 0) {
        await notify(tx, { userId: p.user_id, type: "coins_reversed", entityType: "coins", data: { coins: row.coins } });
      }
      if (p?.user_id) await audit(tx, null, "billing.refund", { type: "user", id: p.user_id }, { invoice: invoiceId, refunded });
    });
  }
}

export type PromotionTargetType = "post" | "activity" | "club" | "community";

const PROMOTION_DAYS = [1, 3, 7] as const;
export type PromotionDays = (typeof PROMOTION_DAYS)[number];
function isPromotionDays(days: number): days is PromotionDays {
  return (PROMOTION_DAYS as readonly number[]).includes(days);
}

/** Activates a paid (or free-credit) promotion. Idempotent. */
async function activatePromotion(tx: Tx, promotionId: string, payment: { amount: number; sessionId: string | null; paymentIntent: string | null } | null) {
  const [p] = await tx<{ id: string; post_id: string | null; target_type: string | null; target_id: string | null; user_id: string | null; days: number; status: string; label: string | null }[]>`
    select id, post_id, target_type, target_id, user_id, days, status, label from public.promotions where id = ${promotionId} for update`;
  if (!p || p.status === "active" || p.status === "expired") return;
  const targetType = ((p.target_type as PromotionTargetType | null) ?? "post");
  const targetId = p.target_id ?? p.post_id;
  let paymentId: string | null = null;
  if (payment) {
    const desc = p.label || `${targetType} promotion, ${p.days} day${p.days > 1 ? "s" : ""}`;
    const [pay] = await tx<{ id: string }[]>`
      insert into public.payments (user_id, kind, amount_cents, currency, status, description, stripe_checkout_session_id, stripe_payment_intent_id)
      values (${p.user_id}, 'promotion', ${payment.amount}, 'eur', 'paid', ${desc},
              ${payment.sessionId}, ${payment.paymentIntent})
      on conflict (stripe_checkout_session_id) do update set status = 'paid'
      returning id`;
    paymentId = pay.id;
  }
  await tx`
    update public.promotions set status = 'active', starts_at = now(), ends_at = now() + make_interval(days => ${p.days}), payment_id = ${paymentId},
      target_type = coalesce(target_type, 'post'), target_id = coalesce(target_id, post_id)
     where id = ${p.id}`;
  if (targetType === "post" && p.post_id) {
    await tx`
      update public.posts set promoted_until = greatest(coalesce(promoted_until, now()), now()) + make_interval(days => ${p.days})
       where id = ${p.post_id}`;
  }
  if (p.user_id) {
    await notify(tx, { userId: p.user_id, type: "promotion", entityType: targetType, entityId: targetId, data: { days: p.days, targetType } });
  }
}


export async function handleCheckoutSession(session: Stripe.Checkout.Session) {
  if (session.mode === "subscription") {
    const subId = idOf(session.subscription as string | { id: string } | null);
    if (subId) await syncSubscription(await stripe().subscriptions.retrieve(subId));
    return;
  }
  if (session.mode === "payment" && session.metadata?.kind === "promotion" && session.metadata.promotion_id) {
    if (session.payment_status !== "paid") return;
    await asSystem((tx) =>
      activatePromotion(tx, session.metadata!.promotion_id, {
        amount: session.amount_total ?? 0,
        sessionId: session.id,
        paymentIntent: idOf(session.payment_intent as string | { id: string } | null),
      }),
    );
  }
}

/**
 * A promotion's payment went through. Normally checkout.session.completed
 * arrives too; whichever comes first activates the promotion (the row lock in
 * activatePromotion makes the second one a no-op). Only a payment of at least
 * the quoted amount counts.
 */
async function handlePaymentIntentSucceeded(pi: Stripe.PaymentIntent): Promise<boolean> {
  if (pi.metadata?.kind !== "promotion" || !pi.metadata.promotion_id || pi.status !== "succeeded") return false;
  await asSystem(async (tx) => {
    const [p] = await tx<{ amount_cents: number | null }[]>`select amount_cents from public.promotions where id = ${pi.metadata.promotion_id}`;
    if (!p) return;
    if ((pi.amount_received ?? 0) < (p.amount_cents ?? 0)) {
      console.warn(`[billing] payment ${pi.id} received ${pi.amount_received} for promotion ${pi.metadata.promotion_id} (quoted ${p.amount_cents}); not activated`);
      return;
    }
    await activatePromotion(tx, pi.metadata.promotion_id, { amount: pi.amount_received, sessionId: null, paymentIntent: pi.id });
  });
  return true;
}

/** A refund event: the charge is read again from Stripe, so its refunded amount is current. */
async function handleRefundObject(refund: Stripe.Refund) {
  const chargeId = idOf(refund.charge as string | { id: string } | null);
  if (!chargeId) return;
  await handleRefund(await stripe().charges.retrieve(chargeId));
}

/** The webhook events this server acts on. Everything else is acknowledged and logged as "ignored". */
export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.expired",
  "checkout.session.async_payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_succeeded",
  "invoice.payment_failed",
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "charge.refunded",
  "refund.created",
  "refund.updated",
] as const;

/**
 * Processes one verified webhook event. Delivery is at-least-once: the event is
 * recorded as done only after it was handled, so a crash or error lets Stripe's
 * retry handle it again (the failure is kept in stripe_event_failures for the
 * admin). Every handler is idempotent (upserts, promotion activation checks the
 * status under a row lock, subscription and invoice updates are serialized per
 * object), so a repeated delivery changes nothing.
 *
 * Plans are granted only from Stripe's own subscription status (active,
 * trialing, past_due during retries), never from the browser's success page.
 */
export async function handleStripeEvent(event: Stripe.Event) {
  const [seen] = await asSystem((tx) => tx`select 1 from public.stripe_events where id = ${event.id}`);
  if (seen) {
    console.info(`[stripe] ${event.id} ${event.type}: duplicate, skipped`);
    return { duplicate: true };
  }
  const objectId = (event.data.object as { id?: string }).id ?? null;
  let handled = true;
  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await handleCheckoutSession(event.data.object as Stripe.Checkout.Session);
        break;
      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        const s = event.data.object as Stripe.Checkout.Session;
        if (s.metadata?.kind === "promotion" && s.metadata.promotion_id) {
          await asSystem((tx) => tx`update public.promotions set status = 'cancelled' where id = ${s.metadata!.promotion_id} and status = 'pending_payment'`);
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
      case "customer.subscription.paused":
      case "customer.subscription.resumed":
        await syncSubscription(event.data.object as Stripe.Subscription);
        break;
      case "invoice.paid":
      case "invoice.payment_succeeded":
        await recordInvoice(event.data.object as Stripe.Invoice, "paid");
        break;
      case "invoice.payment_failed":
        await recordInvoice(event.data.object as Stripe.Invoice, "failed");
        break;
      case "payment_intent.succeeded":
        handled = await handlePaymentIntentSucceeded(event.data.object as Stripe.PaymentIntent);
        break;
      case "payment_intent.payment_failed": {
        // Subscription payment failures arrive as invoice.payment_failed; a failed
        // promotion payment leaves the promotion pending until its Checkout expires.
        const pi = event.data.object as Stripe.PaymentIntent;
        console.warn(`[stripe] payment ${pi.id} failed: ${pi.last_payment_error?.code ?? "unknown"}`);
        break;
      }
      case "charge.refunded":
        await handleRefund(event.data.object as Stripe.Charge);
        break;
      case "refund.created":
      case "refund.updated":
        await handleRefundObject(event.data.object as Stripe.Refund);
        break;
      default:
        handled = false;
        break;
    }
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 1000);
    await asSystem((tx) => tx`
      insert into public.stripe_event_failures (id, type, object_id, error) values (${event.id}, ${event.type}, ${objectId}, ${message})
      on conflict (id) do update set attempts = stripe_event_failures.attempts + 1, error = excluded.error, last_failed_at = now(), resolved_at = null`)
      .catch((err) => console.error("[stripe] could not record the failure:", (err as Error).message));
    throw e;
  }
  const outcome = handled ? "processed" : "ignored";
  await asSystem(async (tx) => {
    await tx`
      insert into public.stripe_events (id, type, object_id, livemode, outcome)
      values (${event.id}, ${event.type}, ${objectId}, ${Boolean(event.livemode)}, ${outcome}) on conflict do nothing`;
    await tx`update public.stripe_event_failures set resolved_at = now() where id = ${event.id} and resolved_at is null`;
  });
  console.info(`[stripe] ${event.id} ${event.type}: ${outcome}`);
  return { duplicate: false, outcome };
}

type ActiveSub = {
  id: string; plan: SubscriptionPlan; club_id: string | null; status: string; stripe_subscription_id: string | null;
  stripe_price_id: string | null; source: string; cancel_at_period_end: boolean;
};

async function activeSubscriptions(userId: string): Promise<ActiveSub[]> {
  return asSystem((tx) => tx<ActiveSub[]>`
    select id, plan, club_id, status, stripe_subscription_id, stripe_price_id, source, cancel_at_period_end from public.subscriptions
     where user_id = ${userId} and status in ('active', 'trialing', 'past_due', 'incomplete', 'unpaid', 'paused')
       and (current_period_end is null or current_period_end > now() - interval '3 days')`);
}

/**
 * Starts (or changes) a paid plan.
 *
 * TOGETHER PREMIUM (for the member): a new subscription through Checkout. A
 * member who already pays monthly can move to yearly; Stripe charges the
 * difference at once and the plan stays on PREMIUM throughout. A member on a
 * legacy Plus or Master subscription is moved to PREMIUM on that same
 * subscription (Stripe prorates).
 *
 * TOGETHER CLUB (for a club): one subscription per verified club, bought by the
 * club's owner. It is separate from PREMIUM: a member can have both.
 *
 * Nothing is sold until the plan's Stripe Product and Price ids are set and
 * confirmed (planOffers).
 */
export async function startCheckout(user: SessionUser, plan: PaidPlan, clubId?: string, interval: BillingInterval = "month"): Promise<{ url: string | null; changed?: boolean }> {
  assertCanPay(user);
  const s = stripe();
  if (!env.stripe.planConfigured(plan)) {
    throw new ApiError(503, "billing_unavailable", `${PLANS[plan].name} can't be bought on this server yet: its Stripe Product and Price aren't configured.`);
  }
  const offers = await planOffers();
  const price = priceFor(plan, interval, offers); // an unavailable price fails here, before anything is created in Stripe
  const subs = await activeSubscriptions(user.id);
  let cancelPath = "/premium?canceled=1";
  const metadata: Record<string, string> = { user_id: user.id, plan, interval };

  if (plan === "club") {
    if (!clubId) throw badRequest("Choose the club for this plan.");
    const [club] = await asSystem((tx) => tx<{ id: string; slug: string; name: string; owner_id: string | null; status: string }[]>`
      select id, slug, name, owner_id, status from public.clubs where id = ${clubId}`);
    if (!club) throw notFound("Club not found.");
    if (club.owner_id !== user.id) throw forbidden("Only the club owner can pay for TOGETHER CLUB.");
    if (club.status !== "verified") throw badRequest("TOGETHER CLUB can be activated once your club is verified. We don't charge you while it's in review.");
    if (subs.some((x) => x.plan === "club" && x.club_id === club.id)) throw conflict("This club already has TOGETHER CLUB.");
    metadata.club_id = club.id;
    cancelPath = `/clubs/${club.slug}/manage?billing=canceled`;
  } else {
    const current = subs.find((x) => x.plan === "premium") ?? subs.find((x) => x.plan === "plus" || x.plan === "master");
    if (current?.plan === "premium") {
      const currentInterval = refForPrice(current.stripe_price_id)?.interval ?? "month";
      if (current.source !== "stripe" || !current.stripe_subscription_id || currentInterval === interval) {
        throw conflict(`You already have ${PLANS.premium.name}.`);
      }
      if (currentInterval === "year") {
        throw badRequest("You pay yearly. To switch to monthly, turn off renewal in Settings → Subscription and choose monthly when your year ends.");
      }
      // Monthly → yearly on the same subscription: the yearly price is charged now (minus the unused
      // month). If that payment fails, Stripe keeps the monthly price, so nothing is granted unpaid.
      const sub = await s.subscriptions.retrieve(current.stripe_subscription_id);
      const item = sub.items.data.find((i) => refForPrice(i.price as unknown as Parameters<typeof refForPrice>[0])?.plan === "premium") ?? sub.items.data[0];
      const updated = await s.subscriptions.update(sub.id, {
        items: [{ id: item.id, price }],
        cancel_at_period_end: false,
        proration_behavior: "always_invoice",
        payment_behavior: "pending_if_incomplete",
      });
      await syncSubscription(updated);
      return { url: null, changed: true };
    }
    if (current && current.source === "stripe" && current.stripe_subscription_id) {
      // Legacy Plus or Master → TOGETHER PREMIUM on the existing subscription (Stripe prorates the difference).
      const sub = await s.subscriptions.retrieve(current.stripe_subscription_id);
      const item = sub.items.data.find((i) => refForPrice(i.price as unknown as Parameters<typeof refForPrice>[0])) ?? sub.items.data[0];
      const updated = await s.subscriptions.update(sub.id, {
        items: [{ id: item.id, price }],
        cancel_at_period_end: false,
        proration_behavior: "create_prorations",
        metadata: { ...sub.metadata, plan, interval },
      });
      await syncSubscription(updated);
      return { url: null, changed: true };
    }
  }

  const customer = await ensureCustomer(user);
  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: user.id,
    line_items: [{ price, quantity: 1 }],
    success_url: `${env.appUrl}/premium/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.appUrl}${cancelPath}`,
    metadata,
    subscription_data: { metadata },
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    locale: "auto",
  });
  return { url: session.url };
}

/**
 * The Stripe customer portal: payment method, invoices, cancellation and (when
 * enabled in the portal configuration) plan changes. Changes made there come
 * back through the webhook like any other.
 */
export async function portalUrl(user: SessionUser): Promise<string> {
  const customer = await ensureCustomer(user);
  const configuration = process.env.STRIPE_PORTAL_CONFIGURATION || undefined;
  const session = await stripe().billingPortal.sessions.create({
    customer,
    return_url: `${env.appUrl}/settings?tab=subscription`,
    ...(configuration ? { configuration } : {}),
  });
  return session.url;
}

export async function setCancelAtPeriodEnd(user: SessionUser, subscriptionRowId: string, cancel: boolean) {
  const [row] = await asSystem((tx) => tx<{ stripe_subscription_id: string | null; user_id: string; source: string }[]>`
    select stripe_subscription_id, user_id, source from public.subscriptions where id = ${subscriptionRowId}`);
  if (!row || row.user_id !== user.id) throw notFound("Subscription not found.");
  if (row.source !== "stripe" || !row.stripe_subscription_id) throw badRequest("This plan was granted by TOGETHER and can't be cancelled here.");
  const updated = await stripe().subscriptions.update(row.stripe_subscription_id, { cancel_at_period_end: cancel });
  await syncSubscription(updated);
}

/** After Checkout: confirm the session belongs to the member and apply it now. */
export async function syncAfterCheckout(user: SessionUser, sessionId: string | null) {
  if (sessionId) {
    const session = await stripe().checkout.sessions.retrieve(sessionId);
    if (session.client_reference_id !== user.id && session.metadata?.user_id !== user.id) throw forbidden();
    await handleCheckoutSession(session);
    return { status: session.status, paymentStatus: session.payment_status, mode: session.mode };
  }
  const [row] = await asSystem((tx) => tx<{ stripe_customer_id: string | null }[]>`select stripe_customer_id from public.users where id = ${user.id}`);
  if (row?.stripe_customer_id) await syncCustomer(row.stripe_customer_id);
  return { status: "synced" };
}

export async function cancelAllForDeletedAccount(userId: string) {
  if (!env.stripe.configured) return;
  const rows = await asSystem((tx) => tx<{ stripe_subscription_id: string }[]>`
    select stripe_subscription_id from public.subscriptions
     where user_id = ${userId} and source = 'stripe' and stripe_subscription_id is not null and status not in ('canceled', 'incomplete_expired')`);
  for (const r of rows) {
    try {
      await stripe().subscriptions.cancel(r.stripe_subscription_id, { prorate: false });
    } catch (e) {
      console.error("[billing] cancel on delete failed:", (e as Error).message);
    }
  }
}

/** Price of a promotion for this member: the plan's discount and its free promotions per month (src/lib/plans.ts). */
export async function promotionQuote(user: SessionUser, days: number) {
  const d = isPromotionDays(days) ? days : 1;
  const base = PROMOTION_PRICES[d];
  const { promotionDiscountPercent: discount, freePromotionsPerMonth } = entitlements(user.plan);
  const amount = Math.round((base * (100 - discount)) / 100);
  let freeAvailable = false;
  if (freePromotionsPerMonth > 0) {
    const [{ n }] = await asSystem((tx) => tx<{ n: number }[]>`
      select count(*)::int as n from public.promotions
       where user_id = ${user.id} and free_credit and status in ('active', 'expired') and created_at >= date_trunc('month', now())`);
    freeAvailable = n < freePromotionsPerMonth;
  }
  return { base, discount, amount, freeAvailable, days: d, currency: "eur", durationsDays: [...PROMOTION_DAYS] };
}

export async function startPromotionTarget(user: SessionUser, args: { targetType: PromotionTargetType; targetId: string; days: number; useFreeCredit: boolean; placement?: "feed" | "featured" | "search" | "discover" }): Promise<{ url: string | null; activated: boolean; promotionId: string }> {
  assertCanPay(user);
  if (!isPromotionDays(args.days)) throw badRequest("Invalid promotion duration.");
  const days = args.days;
  const placement = args.placement ?? "featured";

  let label = `${args.targetType} promotion`;
  let successPath = "/premium?promotion=success";
  let cancelPath = "/premium?promotion=canceled";
  let postId: string | null = null;

  if (args.targetType === "post") {
    const [post] = await asSystem((tx) => tx<{ id: string; author_id: string; status: string; visibility: string }[]>`
      select id, author_id, status, visibility from public.posts where id = ${args.targetId}`);
    if (!post || post.author_id !== user.id) throw notFound("Post not found.");
    if (post.status !== "active") throw badRequest("Only active posts can be promoted.");
    if (post.visibility !== "everyone") throw badRequest("Only public posts can be promoted.");
    postId = post.id;
    label = `Post promotion, ${days} day${days > 1 ? "s" : ""}`;
    successPath = `/post/${post.id}?promotion=success&session_id={CHECKOUT_SESSION_ID}`;
    cancelPath = `/post/${post.id}?promotion=canceled`;
  } else if (args.targetType === "activity") {
    const [event] = await asSystem((tx) => tx<{ id: string; creator_id: string; status: string; title: string }[]>`
      select id, creator_id, status, title from public.events where id = ${args.targetId}`);
    if (!event || event.creator_id !== user.id) throw notFound("Activity not found.");
    if (event.status !== "active") throw badRequest("Only active activities can be promoted.");
    label = `Activity promotion: ${event.title.slice(0, 60)}`;
    successPath = `/events/${event.id}?promotion=success&session_id={CHECKOUT_SESSION_ID}`;
    cancelPath = `/events/${event.id}?promotion=canceled`;
  } else if (args.targetType === "club") {
    const [club] = await asSystem((tx) => tx<{ id: string; owner_id: string | null; status: string; name: string; slug: string }[]>`
      select id, owner_id, status, name, slug from public.clubs where id = ${args.targetId}`);
    if (!club || club.owner_id !== user.id) throw notFound("Club not found.");
    if (club.status !== "verified") throw badRequest("Only verified clubs can be promoted.");
    label = `Club promotion: ${club.name.slice(0, 60)}`;
    successPath = `/clubs/${club.slug}?promotion=success&session_id={CHECKOUT_SESSION_ID}`;
    cancelPath = `/clubs/${club.slug}?promotion=canceled`;
  } else if (args.targetType === "community") {
    const [community] = await asSystem((tx) => tx<{ id: string; owner_id: string | null; status: string; name: string; slug: string }[]>`
      select id, owner_id, status, name, slug from public.communities where id = ${args.targetId}`);
    if (!community || community.owner_id !== user.id) throw notFound("Community not found.");
    if (community.status !== "active") throw badRequest("Only active communities can be promoted.");
    label = `Community promotion: ${community.name.slice(0, 60)}`;
    successPath = `/communities/${community.slug}?promotion=success&session_id={CHECKOUT_SESSION_ID}`;
    cancelPath = `/communities/${community.slug}?promotion=canceled`;
  } else {
    throw badRequest("Invalid promotion target type.");
  }

  const quote = await promotionQuote(user, days);

  if (args.useFreeCredit) {
    if (args.targetType !== "post") throw badRequest("The free monthly promotion credit currently applies to posts.");
    if (!quote.freeAvailable) throw badRequest("Your free promotion for this month has been used.");
    const promotionId = await asSystem(async (tx) => {
      const [p] = await tx<{ id: string }[]>`
        insert into public.promotions (post_id, target_type, target_id, user_id, days, status, amount_cents, discount_percent, free_credit, placement, label)
        values (${postId}, ${args.targetType}, ${args.targetId}, ${user.id}, ${days}, 'pending_payment', 0, 100, true, ${placement}, ${label}) returning id`;
      await activatePromotion(tx, p.id, null);
      await audit(tx, user.id, "promotion.free_credit", { type: args.targetType, id: args.targetId }, { days });
      return p.id;
    }, user.id);
    return { url: null, activated: true, promotionId };
  }

  const s = stripe();
  const customer = await ensureCustomer(user);
  const [promo] = await asSystem((tx) => tx<{ id: string }[]>`
    insert into public.promotions (post_id, target_type, target_id, user_id, days, status, amount_cents, discount_percent, placement, label)
    values (${postId}, ${args.targetType}, ${args.targetId}, ${user.id}, ${days}, 'pending_payment', ${quote.amount}, ${quote.discount}, ${placement}, ${label}) returning id`);
  const metadata = { kind: "promotion", promotion_id: promo.id, user_id: user.id, target_type: args.targetType, target_id: args.targetId, post_id: postId ?? "" };
  const session = await s.checkout.sessions.create({
    mode: "payment",
    customer,
    client_reference_id: user.id,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "eur",
        unit_amount: quote.amount,
        product_data: {
          name: `TOGETHER ${args.targetType} promotion - ${days} day${days > 1 ? "s" : ""}`,
          description: quote.discount ? `Includes your ${quote.discount}% member discount` : "Paid promotion on TOGETHER. Clearly labeled as promoted.",
        },
      },
    }],
    metadata,
    payment_intent_data: { metadata },
    success_url: `${env.appUrl}${successPath}`,
    cancel_url: `${env.appUrl}${cancelPath}`,
    locale: "auto",
  });
  await asSystem((tx) => tx`update public.promotions set stripe_session_id = ${session.id} where id = ${promo.id}`);
  return { url: session.url, activated: false, promotionId: promo.id };
}

export async function startPromotion(user: SessionUser, postId: string, days: 1 | 3 | 7, useFreeCredit: boolean): Promise<{ url: string | null; activated: boolean }> {
  const r = await startPromotionTarget(user, { targetType: "post", targetId: postId, days, useFreeCredit, placement: "feed" });
  return { url: r.url, activated: r.activated };
}
