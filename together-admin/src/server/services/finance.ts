/**
 * Pure money arithmetic for the Payments, Subscriptions and Overview pages.
 * All amounts are integers in the currency's minor unit (cents); nothing is
 * converted between currencies. No imports, so tests load this file directly.
 *
 * Definitions shown on the pages:
 *  - gross     = successful charges in the period (before refunds and fees)
 *  - refunds   = money returned to customers in the period
 *  - fees      = Stripe fees in the period (only known from Stripe itself)
 *  - net       = gross − refunds − fees (with webhook records: gross − refunds, fees unknown)
 *  - available / pending balance = what Stripe reports right now; this is NOT revenue
 * Pending and failed charges are counted separately and never added to gross.
 */

export type BalanceTxn = { type: string; amount: number; fee: number; net: number; currency: string; created: number };
export type Totals = { gross: number; refunds: number; fees: number; net: number; disputes: number; count: number };

const CHARGE_TYPES = new Set(["charge", "payment"]);
const REFUND_TYPES = new Set(["refund", "payment_refund", "payment_failure_refund"]);
const DISPUTE_TYPES = new Set(["adjustment", "dispute"]);

const empty = (): Totals => ({ gross: 0, refunds: 0, fees: 0, net: 0, disputes: 0, count: 0 });

/** Revenue totals per currency from Stripe balance transactions. Payouts and transfers are not revenue and are skipped. */
export function summarizeBalanceTransactions(list: BalanceTxn[]): Record<string, Totals> {
  const out: Record<string, Totals> = {};
  for (const t of list) {
    const cur = t.currency.toLowerCase();
    const s = (out[cur] ??= empty());
    if (CHARGE_TYPES.has(t.type)) {
      s.gross += t.amount;
      s.fees += t.fee;
      s.count += 1;
    } else if (REFUND_TYPES.has(t.type)) {
      s.refunds += -t.amount;
      s.fees += t.fee;
    } else if (DISPUTE_TYPES.has(t.type)) {
      s.disputes += -t.amount;
      s.fees += t.fee;
    } else if (t.type === "stripe_fee") {
      s.fees += -t.amount;
    } else {
      continue;
    }
  }
  for (const s of Object.values(out)) s.net = s.gross - s.refunds - s.disputes - s.fees;
  return out;
}

export type ChargeLike = { status: string; amount: number; amount_refunded: number; currency: string; refunded: boolean; captured?: boolean };
export type ChargeTotals = { succeeded: number; succeededCount: number; refunded: number; pending: number; pendingCount: number; failed: number; failedCount: number };

/** Counts charges by status. A pending charge is never counted as successful. */
export function summarizeCharges(list: ChargeLike[]): Record<string, ChargeTotals> {
  const out: Record<string, ChargeTotals> = {};
  for (const c of list) {
    const s = (out[c.currency.toLowerCase()] ??= { succeeded: 0, succeededCount: 0, refunded: 0, pending: 0, pendingCount: 0, failed: 0, failedCount: 0 });
    if (c.status === "succeeded" && c.captured !== false) {
      s.succeeded += c.amount;
      s.succeededCount += 1;
      s.refunded += c.amount_refunded;
    } else if (c.status === "pending" || (c.status === "succeeded" && c.captured === false)) {
      s.pending += c.amount;
      s.pendingCount += 1;
    } else if (c.status === "failed") {
      s.failed += c.amount;
      s.failedCount += 1;
    }
  }
  return out;
}

export type LocalPayment = { status: string; amount_cents: number; currency: string };
export type LocalTotals = { gross: number; refunds: number; net: number; paidCount: number; pending: number; pendingCount: number; failed: number; failedCount: number };

/**
 * Totals from the app's payments table (written by verified Stripe webhooks).
 * A refunded payment was paid first, so it counts in gross and in refunds.
 * Stripe fees are not in these records, so net here is before fees.
 */
export function summarizeLocalPayments(list: LocalPayment[]): Record<string, LocalTotals> {
  const out: Record<string, LocalTotals> = {};
  for (const p of list) {
    const s = (out[p.currency.toLowerCase()] ??= { gross: 0, refunds: 0, net: 0, paidCount: 0, pending: 0, pendingCount: 0, failed: 0, failedCount: 0 });
    if (p.status === "paid" || p.status === "refunded") {
      s.gross += p.amount_cents;
      s.paidCount += 1;
      if (p.status === "refunded") s.refunds += p.amount_cents;
    } else if (p.status === "pending") {
      s.pending += p.amount_cents;
      s.pendingCount += 1;
    } else if (p.status === "failed") {
      s.failed += p.amount_cents;
      s.failedCount += 1;
    }
  }
  for (const s of Object.values(out)) s.net = s.gross - s.refunds;
  return out;
}

/** Calendar buckets ("YYYY-MM" or "YYYY-MM-DD") in a time zone. */
export function bucketKey(ms: number, unit: "day" | "month", timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return unit === "month" ? `${get("year")}-${get("month")}` : `${get("year")}-${get("month")}-${get("day")}`;
}

/** Sums amount per bucket for one currency; keys listed in `keys` are always present (zero when empty). */
export function sumByBucket(items: { at: number; amount: number; currency: string }[], currency: string, unit: "day" | "month", timeZone: string, keys: string[] = []) {
  const map = new Map<string, number>(keys.map((k) => [k, 0]));
  for (const i of items) {
    if (i.currency.toLowerCase() !== currency) continue;
    const k = bucketKey(i.at, unit, timeZone);
    map.set(k, (map.get(k) ?? 0) + i.amount);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, amount]) => ({ key, amount }));
}

/** The currency with the most volume (ties → "eur", else alphabetical). */
export function mainCurrency(totals: Record<string, { gross?: number; succeeded?: number }>, fallback = "eur"): string {
  const entries = Object.entries(totals).map(([c, t]) => [c, t.gross ?? t.succeeded ?? 0] as const);
  if (!entries.length) return fallback;
  entries.sort((a, b) => b[1] - a[1] || (a[0] === fallback ? -1 : b[0] === fallback ? 1 : a[0].localeCompare(b[0])));
  return entries[0][0];
}

export type SubLike = { status: string; cancel_at_period_end: boolean };
export function subscriptionCounts(list: SubLike[]) {
  const c = { active: 0, trialing: 0, pastDue: 0, unpaid: 0, incomplete: 0, canceled: 0, cancelingAtPeriodEnd: 0, paused: 0 };
  for (const s of list) {
    if (s.status === "active") {
      c.active += 1;
      if (s.cancel_at_period_end) c.cancelingAtPeriodEnd += 1;
    } else if (s.status === "trialing") c.trialing += 1;
    else if (s.status === "past_due") c.pastDue += 1;
    else if (s.status === "unpaid") c.unpaid += 1;
    else if (s.status === "incomplete" || s.status === "incomplete_expired") c.incomplete += 1;
    else if (s.status === "canceled") c.canceled += 1;
    else if (s.status === "paused") c.paused += 1;
  }
  return c;
}
