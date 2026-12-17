import "server-only";
import { z } from "zod";
import { dropTotal, json, sql, tx, type Tx } from "../db";
import { audit } from "../audit";
import { AdminError, badRequest, conflict, notFound, zReason, zUuid } from "../http";
import { COIN_KINDS, type CoinKind } from "../../../../src/lib/shop";
import type { Range } from "./range";

/**
 * Coins economy. Balances only ever change through app.coin_post(), which
 * locks the wallet, refuses to go below zero, writes the append-only ledger and
 * ignores a repeated idempotency key. This file decides what may be posted and
 * records who did it and why.
 */
type Actor = { adminId: string; ip: string };
const PAGE = 25;
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = Object.keys(COIN_KINDS) as [CoinKind, ...CoinKind[]];

export async function coinsOverview(range: Range) {
  const s = sql();
  const [[totals], byKind, daily, rules, subscribers, [rewards]] = await Promise.all([
    s<{ balance: number; earned: number; spent: number; holders: number }[]>`
      select coalesce(sum(balance), 0)::float8 as balance, coalesce(sum(lifetime_earned), 0)::float8 as earned,
             coalesce(sum(lifetime_spent), 0)::float8 as spent, count(*) filter (where balance > 0)::int as holders
      from public.coin_wallets`,
    s<{ kind: CoinKind; coins: number; entries: number; members: number }[]>`
      select kind, sum(amount)::float8 as coins, count(*)::int as entries, count(distinct user_id)::int as members
      from public.coin_transactions where created_at >= ${range.start} and created_at < ${range.end}
      group by kind order by abs(sum(amount)) desc`,
    s<{ day: string; earned: number; spent: number }[]>`
      select to_char(d.day, 'YYYY-MM-DD') as day,
             coalesce(sum(t.amount) filter (where t.amount > 0 and t.kind <> 'purchase_refund'), 0)::float8 as earned,
             coalesce(-sum(t.amount) filter (where t.kind in ('purchase', 'purchase_refund')), 0)::float8 as spent
      from generate_series(date_trunc('day', ${range.start}::timestamptz at time zone ${range.tz}),
                           date_trunc('day', (${range.end}::timestamptz - interval '1 millisecond') at time zone ${range.tz}), interval '1 day') as d(day)
      left join public.coin_transactions t
        on t.created_at >= d.day at time zone ${range.tz} and t.created_at < (d.day + interval '1 day') at time zone ${range.tz}
      group by d.day order by d.day`,
    s<{ plan: string; interval: string; coins: number; enabled: boolean; updated_at: Date }[]>`
      select plan, interval, coins, enabled, updated_at from public.coin_reward_rules
      order by array_position(array['premium','club','plus','master'], plan), interval`,
    s<{ plan: string; members: number }[]>`
      select plan, count(distinct user_id)::int as members from public.subscriptions
      where source = 'stripe' and status in ('active', 'trialing') group by plan`,
    s<{ granted: number; reversed: number }[]>`
      select coalesce(sum(coins), 0)::float8 as granted, coalesce(sum(recovered) filter (where status = 'reversed'), 0)::float8 as reversed
      from public.coin_subscription_rewards where created_at >= ${range.start} and created_at < ${range.end}`,
  ]);
  return {
    range: { key: range.key, label: range.label },
    totals,
    byKind,
    daily,
    rules: rules.map((r) => ({ ...r, members: subscribers.find((x) => x.plan === r.plan)?.members ?? 0 })),
    rewards,
    updatedAt: new Date().toISOString(),
  };
}

const REWARD_PLANS = ["premium", "club", "plus", "master"] as const;
const REWARD_INTERVALS = ["month", "year"] as const;

export const rewardRulesInput = z
  .object({
    rules: z
      .array(z.object({
        plan: z.enum(REWARD_PLANS),
        interval: z.enum(REWARD_INTERVALS),
        coins: z.number().int("Use whole Coins.").min(0, "Use 0 or more.").max(1_000_000, "At most 1,000,000 Coins."),
        enabled: z.boolean(),
      }).strict())
      // One row per plan and billing period (migration 0030 added PREMIUM, so the table holds 8 rows).
      .min(1).max(REWARD_PLANS.length * REWARD_INTERVALS.length),
    reason: zReason,
  })
  .strict();

/** What a paid plan period pays out. Applies to payments confirmed by Stripe from now on. */
export async function saveRewardRules(body: z.infer<typeof rewardRulesInput>, actor: Actor) {
  const keys = new Set(body.rules.map((r) => `${r.plan}.${r.interval}`));
  if (keys.size !== body.rules.length) throw badRequest("Each plan and billing period can appear once.");
  for (const r of body.rules) {
    if (r.enabled && r.coins < 1) throw badRequest("Enter an amount before switching a reward on.", { [`${r.plan}.${r.interval}`]: "Enter at least 1 Coin" });
  }
  return tx(async (t) => {
    const before = await t<{ plan: string; interval: string; coins: number; enabled: boolean }[]>`select plan, interval, coins, enabled from public.coin_reward_rules for update`;
    const changes: Record<string, unknown>[] = [];
    for (const r of body.rules) {
      const old = before.find((b) => b.plan === r.plan && b.interval === r.interval);
      if (!old || (old.coins === r.coins && old.enabled === r.enabled)) continue;
      await t`update public.coin_reward_rules set coins = ${r.coins}, enabled = ${r.enabled}, updated_at = now(), updated_by = ${actor.adminId}
              where plan = ${r.plan} and interval = ${r.interval}`;
      changes.push({ plan: r.plan, interval: r.interval, from: { coins: old.coins, enabled: old.enabled }, to: { coins: r.coins, enabled: r.enabled } });
    }
    if (!changes.length) return { ok: true, changed: 0 };
    await audit(t, { ...actor, action: "coins.rewards_changed", targetType: "coin_reward_rules", reason: body.reason, metadata: { changes } });
    return { ok: true, changed: changes.length };
  });
}

// ─── Wallets ────────────────────────────────────────────────────────────────

export const walletQuery = z.object({
  q: z.string().trim().max(120).default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** Members with their balance: the largest first, or whoever matches the search. */
export async function listWallets({ q, page }: z.infer<typeof walletQuery>) {
  const s = sql();
  const like = `%${likeEscape(q)}%`;
  const id = UUID.test(q) ? q.toLowerCase() : "";
  const rows = await s<{ id: string; username: string | null; display_name: string | null; plan: string; status: string; balance: number; earned: number; spent: number; last_at: Date | null; total: number }[]>`
    select u.id, p.nickname as username, p.display_name, u.plan, u.status, coalesce(w.balance, 0) as balance,
           coalesce(w.lifetime_earned, 0)::float8 as earned, coalesce(w.lifetime_spent, 0)::float8 as spent, w.updated_at as last_at,
           count(*) over ()::int as total
    from public.users u
    left join public.profiles p on p.user_id = u.id
    left join public.coin_wallets w on w.user_id = u.id
    where u.status <> 'deleted'
      and case when ${q} = '' then coalesce(w.lifetime_earned, 0) > 0
               else u.id::text = ${id} or p.nickname ilike ${like} or p.display_name ilike ${like} or u.email ilike ${like} end
    order by coalesce(w.balance, 0) desc, u.created_at desc, u.id
    limit ${PAGE} offset ${(page - 1) * PAGE}`;
  return { items: dropTotal(rows), total: rows[0]?.total ?? 0, page, pageSize: PAGE };
}

export const ledgerQuery = z.object({
  q: z.string().trim().max(120).default(""),
  kind: z.enum(["all", ...KINDS]).default("all"),
  user: zUuid.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export async function listLedger(query: z.infer<typeof ledgerQuery>) {
  const s = sql();
  const like = `%${likeEscape(query.q)}%`;
  const id = UUID.test(query.q) ? query.q.toLowerCase() : "";
  const rows = await s<{ id: string; user_id: string; username: string | null; amount: number; balance_after: number; kind: CoinKind; note: string; created_at: Date; total: number }[]>`
    select t.id::text as id, t.user_id, p.nickname as username, t.amount, t.balance_after, t.kind, t.note, t.created_at, count(*) over ()::int as total
    from public.coin_transactions t left join public.profiles p on p.user_id = t.user_id
    where (${query.kind} = 'all' or t.kind = ${query.kind})
      and (${query.user ?? null}::uuid is null or t.user_id = ${query.user ?? null}::uuid)
      and (${query.q} = '' or t.user_id::text = ${id} or p.nickname ilike ${like} or t.note ilike ${like})
    order by t.id desc limit ${PAGE} offset ${(query.page - 1) * PAGE}`;
  return { items: dropTotal(rows), total: rows[0]?.total ?? 0, page: query.page, pageSize: PAGE };
}

// ─── Adjustments and refunds ────────────────────────────────────────────────

/** Translates the ledger's own refusal into something the owner can act on. */
async function post(t: Tx, args: { userId: string; amount: number; kind: CoinKind; refType: string; refId: string | null; key: string; note: string }) {
  try {
    const [r] = await t<{ balance: number }[]>`
      select app.coin_post(${args.userId}, ${args.amount}, ${args.kind}, ${args.refType}, ${args.refId}, ${args.key}, ${args.note}) as balance`;
    return r.balance;
  } catch (e) {
    if ((e as { code?: string }).code === "TG402") throw new AdminError(409, "not_enough_coins", "This member has fewer Coins than you want to remove.", { amount: "More than the balance" });
    throw e;
  }
}

export const adjustInput = z
  .object({
    userId: zUuid,
    amount: z.number().int("Use whole Coins.").min(-100_000, "At most 100,000 Coins at once.").max(100_000, "At most 100,000 Coins at once.").refine((n) => n !== 0, "Enter an amount other than 0."),
    note: z.string().trim().max(120, "At most 120 characters.").default(""),
    /** Chosen by the browser once per dialog, so a double click or a retry posts only once. */
    requestId: zUuid,
    reason: zReason,
  })
  .strict();

export async function adjustBalance(body: z.infer<typeof adjustInput>, actor: Actor) {
  return tx(async (t) => {
    const [user] = await t<{ id: string; status: string }[]>`select id, status from public.users where id = ${body.userId}`;
    if (!user) throw notFound("Member not found.");
    if (user.status === "deleted") throw conflict("This account was deleted.");
    const key = `adjustment:${body.requestId}`;
    const [done] = await t`select 1 from public.coin_transactions where idempotency_key = ${key}`;
    const balance = await post(t, { userId: user.id, amount: body.amount, kind: "team_adjustment", refType: "admin", refId: null, key, note: body.note });
    if (done) return { ok: true, balance, repeated: true };
    await t`insert into public.notifications (user_id, type, entity_type, data)
            values (${user.id}, ${body.amount > 0 ? "coins_reward" : "coins_reversed"}, 'coins', ${json({ coins: Math.abs(body.amount), source: "team", note: body.note })})`;
    await audit(t, { ...actor, action: "coins.adjusted", targetType: "user", targetId: user.id, reason: body.reason, metadata: { amount: body.amount, balance, note: body.note } });
    await t`insert into public.audit_log (actor_id, action, target_type, target_id, details)
            values (null, 'owner.coins.adjusted', 'user', ${user.id}, ${json({ amount: body.amount, balance, via: "together_admin" })})`;
    return { ok: true, balance };
  });
}

export const purchaseQuery = z.object({
  q: z.string().trim().max(120).default(""),
  state: z.enum(["all", "owned", "refunded"]).default("all"),
  item: zUuid.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export async function listPurchases(query: z.infer<typeof purchaseQuery>) {
  const s = sql();
  const like = `%${likeEscape(query.q)}%`;
  const id = UUID.test(query.q) ? query.q.toLowerCase() : "";
  const rows = await s<{ id: string; user_id: string; username: string | null; item_id: string; item: string; kind: string; price_paid: number; created_at: Date; refunded_at: Date | null; refund_reason: string | null; total: number }[]>`
    select b.id, b.user_id, p.nickname as username, b.item_id, i.name as item, i.kind, b.price_paid, b.created_at, b.refunded_at, b.refund_reason,
           count(*) over ()::int as total
    from public.shop_purchases b
    join public.shop_items i on i.id = b.item_id
    left join public.profiles p on p.user_id = b.user_id
    where (${query.state} = 'all' or (b.refunded_at is not null) = ${query.state === "refunded"})
      and (${query.item ?? null}::uuid is null or b.item_id = ${query.item ?? null}::uuid)
      and (${query.q} = '' or b.user_id::text = ${id} or p.nickname ilike ${like} or i.name ilike ${like})
    order by b.created_at desc, b.id limit ${PAGE} offset ${(query.page - 1) * PAGE}`;
  return { items: dropTotal(rows), total: rows[0]?.total ?? 0, page: query.page, pageSize: PAGE };
}

export const refundInput = z.object({ reason: zReason }).strict();

/** Gives the Coins of one purchase back and takes the cosmetic away again. */
export async function refundPurchase(id: string, reason: string, actor: Actor) {
  return tx(async (t) => {
    const [p] = await t<{ id: string; user_id: string; item_id: string; price_paid: number; refunded_at: Date | null; name: string }[]>`
      select b.id, b.user_id, b.item_id, b.price_paid, b.refunded_at, i.name
      from public.shop_purchases b join public.shop_items i on i.id = b.item_id where b.id = ${id} for update of b`;
    if (!p) throw notFound("Purchase not found.");
    if (p.refunded_at) throw conflict("This purchase was already refunded.");
    let balance: number | null = null;
    if (p.price_paid > 0) {
      balance = await post(t, { userId: p.user_id, amount: p.price_paid, kind: "purchase_refund", refType: "shop_item", refId: p.item_id, key: `purchase-refund:${p.id}`, note: p.name });
    }
    await t`update public.shop_purchases set refunded_at = now(), refund_reason = ${reason} where id = ${p.id}`;
    await t`update public.shop_items set sold_count = greatest(0, sold_count - 1) where id = ${p.item_id}`;
    await t`
      update public.profile_cosmetics set
        banner_id = nullif(banner_id, ${p.item_id}), frame_id = nullif(frame_id, ${p.item_id}), decoration_id = nullif(decoration_id, ${p.item_id}),
        background_id = nullif(background_id, ${p.item_id}), effect_id = nullif(effect_id, ${p.item_id}), nameplate_id = nullif(nameplate_id, ${p.item_id})
      where user_id = ${p.user_id}`;
    await t`insert into public.notifications (user_id, type, entity_type, data)
            values (${p.user_id}, 'coins_reward', 'coins', ${json({ coins: p.price_paid, source: "refund", item: p.name })})`;
    await audit(t, { ...actor, action: "shop.purchase_refunded", targetType: "shop_purchase", targetId: p.id, reason, metadata: { userId: p.user_id, item: p.name, coins: p.price_paid } });
    await t`insert into public.audit_log (actor_id, action, target_type, target_id, details)
            values (null, 'owner.shop.purchase_refunded', 'user', ${p.user_id}, ${json({ item: p.name, coins: p.price_paid, via: "together_admin" })})`;
    return { ok: true, balance };
  });
}
