import "server-only";
import Stripe from "stripe";
import { sql } from "../db";
import { config } from "../env";
import type { Range } from "./range";
import {
  bucketKey,
  mainCurrency,
  subscriptionCounts,
  sumByBucket,
  summarizeBalanceTransactions,
  summarizeCharges,
  summarizeLocalPayments,
  type BalanceTxn,
} from "./finance";

/**
 * Read-only Stripe access for the owner. Uses ADMIN_STRIPE_SECRET_KEY (ideally
 * a restricted, read-only key) or else the app's STRIPE_SECRET_KEY, only on the
 * server. Nothing here creates charges, refunds, payouts or transfers. When
 * Stripe is not configured or not reachable, the pages fall back to the app's
 * payments/subscriptions tables, which only verified webhooks write, and say so.
 */
let client: Stripe | null = null;
let clientKey = "";

function stripe(): Stripe | null {
  const c = config().stripe;
  const key = process.env.ADMIN_STRIPE_SECRET_KEY || c.secretKey;
  if (!key) return null;
  if (client && clientKey === key) return client;
  const opts: Stripe.StripeConfig = { maxNetworkRetries: 1, timeout: 15_000, appInfo: { name: "TOGETHER ADMIN", version: "1.0.0" } };
  if (c.apiBase) {
    const u = new URL(c.apiBase);
    opts.host = u.hostname;
    opts.port = u.port || (u.protocol === "https:" ? "443" : "80");
    opts.protocol = u.protocol === "http:" ? "http" : "https";
  }
  client = new Stripe(key, opts);
  clientKey = key;
  return client;
}

export const stripeMode = (): "live" | "test" | null => {
  const key = process.env.ADMIN_STRIPE_SECRET_KEY || config().stripe.secretKey;
  if (!key) return null;
  return /_live_/.test(key) ? "live" : "test";
};

// Small cache so moving between pages doesn't refetch everything (60 s; ?refresh=1 skips it).
const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ttlMs: number, refresh: boolean, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (!refresh && hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 100) cache.delete(cache.keys().next().value as string);
  return value;
}

const sec = (d: Date) => Math.floor(d.getTime() / 1000);

async function collect<T>(iter: AsyncIterable<T>, max: number): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  for await (const x of iter) {
    if (items.length >= max) return { items, truncated: true };
    items.push(x);
  }
  return { items, truncated: false };
}

function stripeErrorMessage(e: unknown) {
  const err = e as { type?: string; message?: string; statusCode?: number };
  if (err?.type === "StripeAuthenticationError") return "Stripe rejected the API key.";
  if (err?.type === "StripePermissionError") return "The Stripe key is missing a read permission this page needs.";
  if (err?.type === "StripeConnectionError") return "Stripe could not be reached.";
  return `Stripe returned an error${err?.statusCode ? ` (${err.statusCode})` : ""}.`;
}

function planForPrice(priceId: string | null | undefined, nickname?: string | null) {
  const e = process.env;
  if (priceId && (priceId === e.STRIPE_PRICE_PREMIUM_MONTHLY || priceId === e.STRIPE_PRICE_PREMIUM_YEARLY)) return "premium";
  if (priceId && (priceId === e.STRIPE_PRICE_CLUB_MONTHLY || priceId === e.STRIPE_PRICE_CLUB_YEARLY || priceId === e.STRIPE_PRICE_CLUB || priceId === e.STRIPE_PRICE_CLUB_ANNUAL)) return "club";
  if (priceId && (priceId === e.STRIPE_PRICE_PLUS || priceId === e.STRIPE_PRICE_PLUS_ANNUAL)) return "plus";
  if (priceId && (priceId === e.STRIPE_PRICE_MASTER || priceId === e.STRIPE_PRICE_MASTER_ANNUAL)) return "master";
  return nickname || priceId || "unknown";
}

type Money = { amount: number; currency: string };

// ------------------------------------------------------------------ local (webhook) records
async function localFinance(range: Range) {
  const s = sql();
  const rows = await s<{ status: string; amount_cents: number; currency: string; at: Date }[]>`
    select status, amount_cents, currency, created_at as at from public.payments
    where created_at >= least(${range.start}, date_trunc('month', now() at time zone ${range.tz}) at time zone ${range.tz}) and created_at < ${range.end}`;
  const inRange = rows.filter((r) => r.at >= range.start && r.at < range.end);
  const totals = summarizeLocalPayments(inRange);
  const currency = mainCurrency(totals);
  const t = totals[currency];
  const paid = (r: { status: string }) => r.status === "paid" || r.status === "refunded";
  const todayKey = bucketKey(Date.now(), "day", range.tz);
  const monthKey = bucketKey(Date.now(), "month", range.tz);
  const sumWhere = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter((r) => r.currency.toLowerCase() === currency && paid(r) && pred(r)).reduce((a, r) => a + r.amount_cents, 0);
  return {
    currency,
    currencies: Object.keys(totals),
    totals: {
      gross: t?.gross ?? 0,
      refunds: t?.refunds ?? 0,
      fees: null as number | null,
      disputes: 0,
      net: t?.net ?? 0,
      successfulCount: t?.paidCount ?? 0,
      pendingCount: t?.pendingCount ?? 0,
      pendingAmount: t?.pending ?? 0,
      failedCount: t?.failedCount ?? 0,
      failedAmount: t?.failed ?? 0,
    },
    otherCurrencies: Object.fromEntries(Object.entries(totals).filter(([c]) => c !== currency).map(([c, v]) => [c, { gross: v.gross, refunds: v.refunds, net: v.net }])),
    today: sumWhere((r) => bucketKey(r.at.getTime(), "day", range.tz) === todayKey),
    month: sumWhere((r) => bucketKey(r.at.getTime(), "month", range.tz) === monthKey),
    series: sumByBucket(inRange.filter(paid).map((r) => ({ at: r.at.getTime(), amount: r.amount_cents, currency: r.currency })), currency, "day", range.tz, dayKeys(range)),
  };
}

export function dayKeys(range: Range): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (let t = range.start.getTime(); t < range.end.getTime(); t += 3_600_000 * 6) {
    const k = bucketKey(t, "day", range.tz);
    if (!seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }
  return keys;
}

// ------------------------------------------------------------------ summary (Overview + Payments)
export type FinanceSummary = Awaited<ReturnType<typeof localFinance>> & {
  source: "stripe" | "webhook_records";
  stripeConfigured: boolean;
  stripeError: string | null;
  mode: "live" | "test" | null;
  balance: { available: Money[]; pending: Money[] } | null;
  truncated: boolean;
  fetchedAt: string;
};

export async function financeSummary(range: Range, refresh = false): Promise<FinanceSummary> {
  const s = stripe();
  const base = { stripeConfigured: !!s, mode: stripeMode(), fetchedAt: new Date().toISOString() };
  if (!s) return { ...(await localFinance(range)), ...base, source: "webhook_records", stripeError: null, balance: null, truncated: false };
  try {
    return await cached(`summary:${sec(range.start)}:${sec(range.end) - (sec(range.end) % 60)}`, 60_000, refresh, async () => {
      const monthStart = (await sql()<{ m: Date }[]>`select date_trunc('month', now() at time zone ${range.tz}) at time zone ${range.tz} as m`)[0].m;
      const from = range.start < monthStart ? range.start : monthStart;
      const [balance, bts, charges] = await Promise.all([
        s.balance.retrieve(),
        collect(s.balanceTransactions.list({ created: { gte: sec(from), lt: sec(range.end) + 1 }, limit: 100 }), 10_000),
        collect(s.charges.list({ created: { gte: sec(range.start), lt: sec(range.end) + 1 }, limit: 100 }), 5_000),
      ]);
      const txns: (BalanceTxn & { at: number })[] = bts.items.map((b) => ({ type: b.type, amount: b.amount, fee: b.fee, net: b.net, currency: b.currency, created: b.created, at: b.created * 1000 }));
      const inRange = txns.filter((t) => t.at >= range.start.getTime() && t.at < range.end.getTime());
      const totals = summarizeBalanceTransactions(inRange);
      const chargeTotals = summarizeCharges(charges.items.map((c) => ({ status: c.status, amount: c.amount, amount_refunded: c.amount_refunded, currency: c.currency, refunded: c.refunded, captured: c.captured })));
      const currency = mainCurrency(totals);
      const t = totals[currency];
      const ct = chargeTotals[currency];
      const revenue = txns.filter((x) => x.type === "charge" || x.type === "payment");
      const todayKey = bucketKey(Date.now(), "day", range.tz);
      const monthKey = bucketKey(Date.now(), "month", range.tz);
      const sumWhere = (pred: (x: (typeof revenue)[number]) => boolean) => revenue.filter((x) => x.currency === currency && pred(x)).reduce((a, x) => a + x.amount, 0);
      return {
        ...base,
        source: "stripe" as const,
        stripeError: null,
        currency,
        currencies: Object.keys(totals),
        totals: {
          gross: t?.gross ?? 0,
          refunds: t?.refunds ?? 0,
          fees: t?.fees ?? 0,
          disputes: t?.disputes ?? 0,
          net: t?.net ?? 0,
          successfulCount: ct?.succeededCount ?? 0,
          pendingCount: ct?.pendingCount ?? 0,
          pendingAmount: ct?.pending ?? 0,
          failedCount: ct?.failedCount ?? 0,
          failedAmount: ct?.failed ?? 0,
        },
        otherCurrencies: Object.fromEntries(Object.entries(totals).filter(([c]) => c !== currency).map(([c, v]) => [c, { gross: v.gross, refunds: v.refunds, net: v.net }])),
        today: sumWhere((x) => bucketKey(x.at, "day", range.tz) === todayKey),
        month: sumWhere((x) => bucketKey(x.at, "month", range.tz) === monthKey),
        series: sumByBucket(revenue.filter((x) => x.at >= range.start.getTime()).map((x) => ({ at: x.at, amount: x.amount, currency: x.currency })), currency, "day", range.tz, dayKeys(range)),
        balance: {
          available: balance.available.map((b) => ({ amount: b.amount, currency: b.currency })),
          pending: balance.pending.map((b) => ({ amount: b.amount, currency: b.currency })),
        },
        truncated: bts.truncated || charges.truncated,
      };
    });
  } catch (e) {
    return { ...(await localFinance(range)), ...base, source: "webhook_records", stripeError: stripeErrorMessage(e), balance: null, truncated: false };
  }
}

// ------------------------------------------------------------------ transactions (Payments page)
export type Transaction = {
  id: string;
  source: "stripe" | "webhook_records";
  customer: string | null;
  customerEmail: string | null;
  userId: string | null;
  username: string | null;
  product: string;
  amount: number;
  refunded: number;
  currency: string;
  status: "succeeded" | "pending" | "failed" | "refunded" | "partially_refunded";
  created: string;
  failureMessage: string | null;
};

async function usersByCustomer(customerIds: string[]) {
  if (!customerIds.length) return new Map<string, { id: string; username: string | null }>();
  const rows = await sql()<{ customer: string; id: string; username: string | null }[]>`
    select u.stripe_customer_id as customer, u.id, p.nickname as username from public.users u
    left join public.profiles p on p.user_id = u.id where u.stripe_customer_id in ${sql()(customerIds)}`;
  return new Map(rows.map((r) => [r.customer, { id: r.id, username: r.username }]));
}

async function productsByIntent(intents: string[]) {
  if (!intents.length) return new Map<string, string>();
  const rows = await sql()<{ pi: string; kind: string; plan: string | null; description: string }[]>`
    select stripe_payment_intent_id as pi, kind, plan, description from public.payments where stripe_payment_intent_id in ${sql()(intents)}`;
  return new Map(rows.map((r) => [r.pi, r.description || [r.kind, r.plan].filter(Boolean).join(" · ")]));
}

export async function transactions(range: Range, status: string, refresh = false): Promise<{ source: "stripe" | "webhook_records"; stripeError: string | null; items: Transaction[]; truncated: boolean }> {
  const s = stripe();
  let stripeError: string | null = null;
  if (s) {
    try {
      const { items: charges, truncated } = await cached(`charges:${sec(range.start)}:${sec(range.end) - (sec(range.end) % 60)}`, 60_000, refresh, () =>
        collect(s.charges.list({ created: { gte: sec(range.start), lt: sec(range.end) + 1 }, limit: 100, expand: ["data.customer"] }), 1_000),
      );
      const customerIds = charges.map((c) => (typeof c.customer === "string" ? c.customer : c.customer?.id)).filter((x): x is string => !!x);
      const intents = charges.map((c) => (typeof c.payment_intent === "string" ? c.payment_intent : c.payment_intent?.id)).filter((x): x is string => !!x);
      const [users, products] = await Promise.all([usersByCustomer([...new Set(customerIds)]), productsByIntent([...new Set(intents)])]);
      const items: Transaction[] = charges.map((c) => {
        const cust = c.customer && typeof c.customer !== "string" && !("deleted" in c.customer && c.customer.deleted) ? (c.customer as Stripe.Customer) : null;
        const custId = typeof c.customer === "string" ? c.customer : c.customer?.id ?? null;
        const local = custId ? users.get(custId) : undefined;
        const pi = typeof c.payment_intent === "string" ? c.payment_intent : c.payment_intent?.id;
        const st: Transaction["status"] =
          c.status === "succeeded" && c.captured !== false
            ? c.refunded
              ? "refunded"
              : c.amount_refunded > 0
                ? "partially_refunded"
                : "succeeded"
            : c.status === "failed"
              ? "failed"
              : "pending";
        return {
          id: c.id,
          source: "stripe",
          customer: cust?.name ?? c.billing_details?.name ?? null,
          customerEmail: cust?.email ?? c.billing_details?.email ?? c.receipt_email ?? null,
          userId: local?.id ?? cust?.metadata?.user_id ?? c.metadata?.user_id ?? null,
          username: local?.username ?? null,
          product: (pi && products.get(pi)) || c.description || c.metadata?.plan || "—",
          amount: c.amount,
          refunded: c.amount_refunded,
          currency: c.currency,
          status: st,
          created: new Date(c.created * 1000).toISOString(),
          failureMessage: c.failure_message ?? null,
        };
      });
      return { source: "stripe", stripeError: null, items: filterStatus(items, status), truncated };
    } catch (e) {
      stripeError = stripeErrorMessage(e);
    }
  }
  const rows = await sql()<
    { id: string; user_id: string | null; username: string | null; email: string | null; kind: string; plan: string | null; description: string; amount_cents: number; currency: string; status: string; created_at: Date; ref: string | null }[]
  >`
    select p.id, p.user_id, pr.nickname as username, u.email, p.kind, p.plan, p.description, p.amount_cents, p.currency, p.status, p.created_at,
           coalesce(p.stripe_payment_intent_id, p.stripe_invoice_id, p.stripe_checkout_session_id) as ref
    from public.payments p left join public.users u on u.id = p.user_id left join public.profiles pr on pr.user_id = p.user_id
    where p.created_at >= ${range.start} and p.created_at < ${range.end}
    order by p.created_at desc limit 1000`;
  const items: Transaction[] = rows.map((r) => ({
    id: r.ref ?? r.id,
    source: "webhook_records",
    customer: r.username,
    customerEmail: r.email,
    userId: r.user_id,
    username: r.username,
    product: r.description || [r.kind, r.plan].filter(Boolean).join(" · "),
    amount: r.amount_cents,
    refunded: r.status === "refunded" ? r.amount_cents : 0,
    currency: r.currency,
    status: r.status === "paid" ? "succeeded" : r.status === "refunded" ? "refunded" : r.status === "failed" ? "failed" : "pending",
    created: r.created_at.toISOString(),
    failureMessage: null,
  }));
  return { source: "webhook_records", stripeError, items: filterStatus(items, status), truncated: rows.length >= 1000 };
}

function filterStatus(items: Transaction[], status: string) {
  if (status === "all") return items;
  if (status === "refunded") return items.filter((t) => t.status === "refunded" || t.status === "partially_refunded");
  return items.filter((t) => t.status === status);
}

// ------------------------------------------------------------------ subscriptions
export type SubscriptionRow = {
  id: string;
  source: "stripe" | "webhook_records" | "admin_grant";
  userId: string | null;
  username: string | null;
  customerEmail: string | null;
  plan: string;
  status: string;
  amount: number | null;
  currency: string | null;
  interval: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  created: string;
};

export async function subscriptions(refresh = false) {
  const s = stripe();
  let stripeError: string | null = null;
  const granted = await sql()<{ id: string; user_id: string; username: string | null; email: string; plan: string; status: string; current_period_end: Date | null; canceled_at: Date | null; created_at: Date; note: string | null }[]>`
    select s.id, s.user_id, p.nickname as username, u.email, s.plan, s.status, s.current_period_end, s.canceled_at, s.created_at, s.note
    from public.subscriptions s join public.users u on u.id = s.user_id left join public.profiles p on p.user_id = s.user_id
    where s.source = 'admin_grant' order by s.created_at desc limit 500`;
  const grants: SubscriptionRow[] = granted.map((g) => ({
    id: g.id, source: "admin_grant", userId: g.user_id, username: g.username, customerEmail: g.email, plan: g.plan, status: g.status,
    amount: null, currency: null, interval: null, currentPeriodEnd: g.current_period_end?.toISOString() ?? null, cancelAtPeriodEnd: false,
    canceledAt: g.canceled_at?.toISOString() ?? null, created: g.created_at.toISOString(),
  }));
  let paid: SubscriptionRow[] = [];
  let source: "stripe" | "webhook_records" = "webhook_records";
  let truncated = false;
  if (s) {
    try {
      const list = await cached("subscriptions", 60_000, refresh, () => collect(s.subscriptions.list({ status: "all", limit: 100, expand: ["data.customer"] }), 2_000));
      truncated = list.truncated;
      const customerIds = list.items.map((x) => (typeof x.customer === "string" ? x.customer : x.customer.id));
      const users = await usersByCustomer([...new Set(customerIds)]);
      paid = list.items.map((x) => {
        const item = x.items.data[0];
        const price = item?.price;
        const custId = typeof x.customer === "string" ? x.customer : x.customer.id;
        const cust = typeof x.customer !== "string" && !("deleted" in x.customer && x.customer.deleted) ? (x.customer as Stripe.Customer) : null;
        const periodEnd = (item as unknown as { current_period_end?: number } | undefined)?.current_period_end ?? (x as unknown as { current_period_end?: number }).current_period_end ?? null;
        const local = users.get(custId);
        return {
          id: x.id,
          source: "stripe" as const,
          userId: local?.id ?? x.metadata?.user_id ?? null,
          username: local?.username ?? null,
          customerEmail: cust?.email ?? null,
          plan: x.metadata?.plan || planForPrice(price?.id, price?.nickname),
          status: x.status,
          amount: price?.unit_amount ?? null,
          currency: price?.currency ?? null,
          interval: price?.recurring?.interval ?? null,
          currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
          cancelAtPeriodEnd: x.cancel_at_period_end,
          canceledAt: x.canceled_at ? new Date(x.canceled_at * 1000).toISOString() : null,
          created: new Date(x.created * 1000).toISOString(),
        };
      });
      source = "stripe";
    } catch (e) {
      stripeError = stripeErrorMessage(e);
    }
  }
  if (source === "webhook_records") {
    const rows = await sql()<{ id: string; user_id: string; username: string | null; email: string; plan: string; status: string; current_period_end: Date | null; cancel_at_period_end: boolean; canceled_at: Date | null; created_at: Date; stripe_subscription_id: string | null }[]>`
      select s.id, s.user_id, p.nickname as username, u.email, s.plan, s.status, s.current_period_end, s.cancel_at_period_end, s.canceled_at, s.created_at, s.stripe_subscription_id
      from public.subscriptions s join public.users u on u.id = s.user_id left join public.profiles p on p.user_id = s.user_id
      where s.source = 'stripe' order by s.created_at desc limit 2000`;
    paid = rows.map((r) => ({
      id: r.stripe_subscription_id ?? r.id, source: "webhook_records", userId: r.user_id, username: r.username, customerEmail: r.email, plan: r.plan, status: r.status,
      amount: null, currency: null, interval: null, currentPeriodEnd: r.current_period_end?.toISOString() ?? null, cancelAtPeriodEnd: r.cancel_at_period_end,
      canceledAt: r.canceled_at?.toISOString() ?? null, created: r.created_at.toISOString(),
    }));
  }
  const counts = subscriptionCounts(paid.map((p) => ({ status: p.status, cancel_at_period_end: p.cancelAtPeriodEnd })));
  const byPlan: Record<string, number> = {};
  for (const p of paid) if (p.status === "active" || p.status === "trialing") byPlan[p.plan] = (byPlan[p.plan] ?? 0) + 1;
  return { source, stripeConfigured: !!s, stripeError, mode: stripeMode(), counts, byPlan, subscriptions: paid, grants, truncated, fetchedAt: new Date().toISOString() };
}

// ------------------------------------------------------------------ payouts + revenue by month (Finance)
export async function payoutsAndMonths(refresh = false) {
  const s = stripe();
  if (!s) return { stripeConfigured: false, stripeError: null, payouts: [], months: [], currency: "eur" };
  try {
    return await cached("finance-months", 10 * 60_000, refresh, async () => {
      const since = new Date();
      since.setUTCMonth(since.getUTCMonth() - 11, 1);
      since.setUTCHours(0, 0, 0, 0);
      const [payouts, bts] = await Promise.all([
        s.payouts.list({ limit: 20 }),
        collect(s.balanceTransactions.list({ created: { gte: sec(since) }, limit: 100 }), 20_000),
      ]);
      const tz = process.env.ADMIN_TIMEZONE || "Europe/Berlin";
      const all = bts.items.map((b) => ({ type: b.type, amount: b.amount, fee: b.fee, net: b.net, currency: b.currency, created: b.created }));
      const totals = summarizeBalanceTransactions(all);
      const currency = mainCurrency(totals);
      const keys: string[] = [];
      for (let i = 11; i >= 0; i--) {
        const d = new Date();
        d.setUTCDate(15);
        d.setUTCMonth(d.getUTCMonth() - i);
        keys.push(bucketKey(d.getTime(), "month", tz));
      }
      const months = keys.map((key) => {
        const inMonth = all.filter((b) => bucketKey(b.created * 1000, "month", tz) === key);
        const t = summarizeBalanceTransactions(inMonth)[currency];
        return { key, gross: t?.gross ?? 0, refunds: t?.refunds ?? 0, fees: t?.fees ?? 0, net: t?.net ?? 0 };
      });
      return {
        stripeConfigured: true,
        stripeError: null,
        currency,
        months,
        truncated: bts.truncated,
        payouts: payouts.data.map((p) => ({ id: p.id, amount: p.amount, currency: p.currency, status: p.status, arrivalDate: new Date(p.arrival_date * 1000).toISOString(), method: p.method, created: new Date(p.created * 1000).toISOString() })),
      };
    });
  } catch (e) {
    return { stripeConfigured: true, stripeError: stripeErrorMessage(e), payouts: [], months: [], currency: "eur" };
  }
}

/** For the health panel: can Stripe be reached with the configured key? */
export async function stripeHealth(): Promise<{ status: "ok" | "error" | "not_configured"; detail: string }> {
  const s = stripe();
  if (!s) return { status: "not_configured", detail: "No Stripe key on the admin server." };
  try {
    await cached("health", 60_000, false, () => s.balance.retrieve());
    return { status: "ok", detail: `Connected (${stripeMode()} mode).` };
  } catch (e) {
    return { status: "error", detail: stripeErrorMessage(e) };
  }
}
