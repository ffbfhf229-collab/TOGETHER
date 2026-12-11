import "server-only";
import Stripe from "stripe";
import { env } from "./env";
import { asSystem, type Tx } from "./db";
import { ApiError, badRequest, forbidden, notFound, conflict } from "./errors";
import { notify, audit } from "./notify";
import type { SessionUser } from "./auth";
import { MASTER_PROMOTION_DISCOUNT, PLANS, PROMOTION_PRICES, type PaidPlan } from "@/lib/constants";

/**
 * Stripe integration: Checkout for subscriptions and promotions, the customer
 * portal, webhooks (the source of truth) and an on-demand sync so a local
 * install without a public webhook URL still shows the right plan after
 * payment. Card data never touches this server.
 */

let client: Stripe | null = null;

export const billingConfigured = () => env.stripe.configured;

export function stripe(): Stripe {
  if (!env.stripe.configured) {
    throw new ApiError(
      503,
      "billing_unavailable",
      "Payments aren't set up on this server yet. The operator needs to add the Stripe keys (README / Payments).",
    );
  }
  if (!client) {
    client = new Stripe(env.stripe.secretKey, { appInfo: { name: "TOGETHER", version: "1.0.0" }, maxNetworkRetries: 2 });
  }
  return client;
}

function annualPrice(plan: PaidPlan): string {
  return plan === "plus" ? env.stripe.pricePlusAnnual : plan === "master" ? env.stripe.priceMasterAnnual : env.stripe.priceClubAnnual;
}

let annualCache: { at: number; value: Record<PaidPlan, number | null> } | null = null;

/**
 * Yearly prices in cents, read from Stripe (cached for 10 minutes), for plans
 * that have their own active EUR yearly price; null otherwise. The Premium page
 * shows these amounts, so it never displays a yearly price Stripe wouldn't charge.
 */
export async function annualPrices(): Promise<Record<PaidPlan, number | null>> {
  const value: Record<PaidPlan, number | null> = { plus: null, master: null, club: null };
  if (!env.stripe.configured) return value;
  if (annualCache && Date.now() - annualCache.at < 10 * 60_000) return annualCache.value;
  for (const plan of ["plus", "master", "club"] as const) {
    const id = annualPrice(plan);
    if (!id) continue;
    try {
      const p = await stripe().prices.retrieve(id);
      if (p.active && p.currency === "eur" && p.recurring?.interval === "year" && p.unit_amount) value[plan] = p.unit_amount;
      else console.warn(`[billing] ${plan} yearly price ${id} is not an active EUR yearly price; yearly billing stays off`);
    } catch (e) {
      console.warn(`[billing] could not read the ${plan} yearly price ${id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  annualCache = { at: Date.now(), value };
  return value;
}

export function priceFor(plan: PaidPlan, interval: "month" | "year" = "month"): string {
  if (interval === "year") {
    // Never fall back to the monthly price: the member chose (and was shown) a yearly plan.
    const price = annualPrice(plan);
    if (!price) throw badRequest("Yearly billing isn't available for this plan yet. Please choose monthly.");
    return price;
  }
  return plan === "plus" ? env.stripe.pricePlus : plan === "master" ? env.stripe.priceMaster : env.stripe.priceClub;
}

export function planForPrice(priceId: string | null | undefined): PaidPlan | null {
  if (!priceId) return null;
  if ([env.stripe.pricePlus, env.stripe.pricePlusAnnual].includes(priceId)) return "plus";
  if ([env.stripe.priceMaster, env.stripe.priceMasterAnnual].includes(priceId)) return "master";
  if ([env.stripe.priceClub, env.stripe.priceClubAnnual].includes(priceId)) return "club";
  return null;
}

const idOf = (v: string | { id: string } | null | undefined) => (v ? (typeof v === "string" ? v : v.id) : null);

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

/** Writes a Stripe subscription into our table. Idempotent. */
export async function syncSubscription(sub: Stripe.Subscription) {
  const priceId = sub.items?.data?.[0]?.price?.id ?? null;
  // Entitlements come from the configured Price catalog, never from metadata
  // on an unrelated product in the same Stripe account.
  const plan = planForPrice(priceId);
  if (!plan || !(plan in PLANS)) {
    console.warn(`[billing] subscription ${sub.id} has an unknown price ${priceId}; ignored`);
    return;
  }
  await asSystem(async (tx) => {
    // Stripe can deliver several events about one subscription at once: handle them one after
    // another, so "did the status change?" (and the notification) is decided only once.
    await tx`select pg_advisory_xact_lock(hashtextextended(${`stripe-sub:${sub.id}`}, 0))`;
    const userId = sub.metadata?.user_id || (await userForCustomer(tx, idOf(sub.customer)));
    if (!userId) {
      console.warn(`[billing] no member for subscription ${sub.id}`);
      return;
    }
    const clubId = plan === "club" ? sub.metadata?.club_id || null : null;
    if (plan === "club" && !clubId) {
      console.warn(`[billing] club subscription ${sub.id} without club_id`);
      return;
    }
    const [before] = await tx<{ status: string; plan: string }[]>`select status, plan from public.subscriptions where stripe_subscription_id = ${sub.id}`;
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
        data: { plan, status: sub.status, active },
      });
      await audit(tx, null, "billing.subscription", { type: "user", id: userId }, { plan, status: sub.status, stripe: sub.id });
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
    const plan = sub?.plan ?? planForPrice((inv.lines?.data?.[0] as unknown as { pricing?: { price_details?: { price?: string } } })?.pricing?.price_details?.price);
    await tx`
      insert into public.payments (user_id, kind, plan, amount_cents, currency, status, description, stripe_invoice_id)
      values (${userId}, 'subscription', ${plan ?? null}, ${amount}, ${inv.currency ?? "eur"}, ${status},
              ${plan ? `${PLANS[plan as PaidPlan]?.name ?? plan} subscription` : "Subscription"}, ${inv.id})
      on conflict (stripe_invoice_id) do update set status = excluded.status, amount_cents = excluded.amount_cents`;
    if (status === "failed" && userId && previous?.status !== "failed") {
      await notify(tx, { userId, type: "payment_failed", entityType: "subscription", data: { plan, amount } });
    }
  });
  if (subId) {
    const sub = await stripe().subscriptions.retrieve(subId);
    await syncSubscription(sub);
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
 * Processes one verified webhook event. Delivery is at-least-once: the event is
 * recorded as done only after it was handled, so a crash or error lets Stripe's
 * retry handle it again. Every handler is idempotent (upserts, promotion
 * activation checks the status under a row lock, subscription and invoice
 * updates are serialized per object), so a repeated delivery changes nothing.
 */
export async function handleStripeEvent(event: Stripe.Event) {
  const [seen] = await asSystem((tx) => tx`select 1 from public.stripe_events where id = ${event.id}`);
  if (seen) return { duplicate: true };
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
    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      const pi = idOf(charge.payment_intent as string | { id: string } | null);
      if (pi && charge.refunded) await asSystem((tx) => tx`update public.payments set status = 'refunded' where stripe_payment_intent_id = ${pi}`);
      break;
    }
    default:
      break;
  }
  await asSystem((tx) => tx`insert into public.stripe_events (id, type) values (${event.id}, ${event.type}) on conflict do nothing`);
  return { duplicate: false };
}

type ActiveSub = { id: string; plan: PaidPlan; club_id: string | null; status: string; stripe_subscription_id: string | null; source: string; cancel_at_period_end: boolean };

async function activeSubscriptions(userId: string): Promise<ActiveSub[]> {
  return asSystem((tx) => tx<ActiveSub[]>`
    select id, plan, club_id, status, stripe_subscription_id, source, cancel_at_period_end from public.subscriptions
     where user_id = ${userId} and status in ('active', 'trialing', 'past_due', 'incomplete', 'unpaid', 'paused')
       and (current_period_end is null or current_period_end > now() - interval '3 days')`);
}

export async function startCheckout(user: SessionUser, plan: PaidPlan, clubId?: string, interval: "month" | "year" = "month"): Promise<{ url: string | null; changed?: boolean }> {
  assertCanPay(user);
  const s = stripe();
  priceFor(plan, interval); // an unavailable yearly price fails here, before anything is created in Stripe
  const subs = await activeSubscriptions(user.id);
  let cancelPath = "/premium?canceled=1";
  const metadata: Record<string, string> = { user_id: user.id, plan, interval };

  if (plan === "club") {
    if (!clubId) throw badRequest("Choose the club for this plan.");
    const [club] = await asSystem((tx) => tx<{ id: string; slug: string; name: string; owner_id: string | null; status: string }[]>`
      select id, slug, name, owner_id, status from public.clubs where id = ${clubId}`);
    if (!club) throw notFound("Club not found.");
    if (club.owner_id !== user.id) throw forbidden("Only the club owner can pay for the Club plan.");
    if (club.status !== "verified") throw badRequest("The Club plan can be activated once your club is verified. We don't charge you while it's in review.");
    if (subs.some((x) => x.plan === "club" && x.club_id === club.id)) throw conflict("This club already has an active Club plan.");
    metadata.club_id = club.id;
    cancelPath = `/clubs/${club.slug}/manage?billing=canceled`;
  } else {
    const current = subs.find((x) => x.plan === "plus" || x.plan === "master");
    if (current?.plan === plan) throw conflict(`You already have ${PLANS[plan].name}.`);
    if (current && current.source === "stripe" && current.stripe_subscription_id) {
      // Switch plan on the existing subscription (Stripe prorates the difference).
      const sub = await s.subscriptions.retrieve(current.stripe_subscription_id);
      const item = sub.items.data[0];
      const updated = await s.subscriptions.update(sub.id, {
        items: [{ id: item.id, price: priceFor(plan, interval) }],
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
    line_items: [{ price: priceFor(plan, interval), quantity: 1 }],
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

export async function promotionQuote(user: SessionUser, days: number) {
  const d = isPromotionDays(days) ? days : 1;
  const base = PROMOTION_PRICES[d];
  const discount = user.plan === "master" ? MASTER_PROMOTION_DISCOUNT : 0;
  const amount = Math.round((base * (100 - discount)) / 100);
  let freeAvailable = false;
  if (user.plan === "master") {
    const [{ n }] = await asSystem((tx) => tx<{ n: number }[]>`
      select count(*)::int as n from public.promotions
       where user_id = ${user.id} and free_credit and status in ('active', 'expired') and created_at >= date_trunc('month', now())`);
    freeAvailable = n === 0;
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
          description: quote.discount ? `Includes your ${quote.discount}% Master discount` : "Paid promotion on TOGETHER. Clearly labeled as promoted.",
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
