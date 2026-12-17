import "server-only";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { ApiError, badRequest, conflict, forbidden, notFound, unauthorized } from "./errors";
import type { Plan } from "@/lib/constants";
import {
  COSMETIC_KINDS, libraryArt, type CoinEntry, type CoinReward, type CoinWallet, type Cosmetic, type CosmeticDesign, type CosmeticKind, type CosmeticSlot,
  type Equipped, type Quest, type QuestCategory, type QuestMetric, type ShopCollection, type ShopItem, type ShopOverview,
} from "@/lib/shop";

/**
 * Shop, TOGETHER Coins and Quests.
 *
 * Nothing here changes a balance directly: this role can't write wallets, the
 * ledger, purchases or claims. Those happen inside the database functions from
 * db/migrations/0026, which check ownership, price, plan, stock and progress
 * again under a row lock. The code below only calls them and words the result.
 */

const assetUrl = (id: string | null) => (id ? `/api/shop/assets/${id}` : null);
// Same as app.plan_rank in the database: every paid member plan (PREMIUM, and the earlier Plus and Master) ranks 1.
const PLAN_RANK: Record<string, number> = { free: 0, premium: 1, plus: 1, master: 1 };

/** Turns the functions' error codes into messages for the member. */
function explain(e: unknown, messages: Partial<Record<string, string>>): never {
  const code = (e as { code?: string })?.code ?? "";
  const text = messages[code];
  switch (code) {
    case "TG401": throw unauthorized();
    case "TG402": throw new ApiError(402, "not_enough_coins", text ?? "You don't have enough Coins for this yet.");
    case "TG403": throw forbidden(text ?? "You can't do that.");
    case "TG404": throw notFound(text ?? "Not found.");
    case "TG409": throw conflict(text ?? "Already done.");
    case "TG410": throw new ApiError(410, "not_available", text ?? "This isn't available any more.");
    case "TG412": throw new ApiError(409, "price_changed", text ?? "The price changed. Please check it and try again.");
    case "TG425": throw badRequest(text ?? "This quest isn't finished yet.");
    default: throw e;
  }
}

// ─── Cosmetics ───────────────────────────────────────────────────────────────

type CosmeticRow = { id: string; kind: CosmeticKind; name: string; design: CosmeticDesign; asset_id: string | null };
const toCosmetic = (r: CosmeticRow): Cosmetic => ({ id: r.id, kind: r.kind, name: r.name, design: r.design ?? {}, assetUrl: assetUrl(r.asset_id) ?? libraryArt(r.design)?.src ?? null });

/** The cosmetics each of these members currently shows. Members without any are left out. */
export async function equippedFor(tx: Tx, userIds: string[]): Promise<Record<string, Equipped>> {
  if (!userIds.length) return {};
  const rows = await tx<(CosmeticRow & { user_id: string })[]>`
    select pc.user_id, i.id, i.kind, i.name, i.design, i.asset_id
      from public.profile_cosmetics pc
      join public.shop_items i on i.id in (pc.banner_id, pc.frame_id, pc.decoration_id, pc.background_id, pc.effect_id, pc.nameplate_id)
     where pc.user_id = any(${userIds}::uuid[])
       and (pc.user_id = app.uid() or not app.is_blocked_between(pc.user_id, app.uid()))`;
  const out: Record<string, Equipped> = {};
  for (const r of rows) (out[r.user_id] ??= {})[COSMETIC_KINDS[r.kind].slot] = toCosmetic(r);
  return out;
}

export async function applyCosmetic(tx: Tx, user: SessionUser, slot: CosmeticSlot, itemId: string | null): Promise<Equipped> {
  try {
    await tx`select app.cosmetic_apply(${slot}, ${itemId})`;
  } catch (e) {
    explain(e, { TG403: "You can only use cosmetics you own.", TG404: "That doesn't fit this spot." });
  }
  return (await equippedFor(tx, [user.id]))[user.id] ?? {};
}

// ─── Catalogue ───────────────────────────────────────────────────────────────

type ItemRow = CosmeticRow & {
  slug: string; description: string; rarity: ShopItem["rarity"]; price_coins: number; plan_required: ShopItem["planRequired"];
  collection_id: string | null; featured: boolean; ends_at: Date | null; stock_limit: number | null; sold_count: number; available: boolean; owned: boolean;
};

/** Everything on sale now, plus what the member already owns (also when it left the shop). */
export async function shopOverview(tx: Tx, user: SessionUser): Promise<ShopOverview> {
  const collections = await tx<{ id: string; slug: string; name: string; description: string; kind: ShopCollection["kind"]; ends_at: Date | null }[]>`
    select id, slug, name, description, kind, ends_at from public.shop_collections
     where status = 'active' and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())
     order by sort_order, name`;
  const rows = await tx<ItemRow[]>`
    with mine as (select item_id from public.shop_purchases where user_id = ${user.id} and refunded_at is null),
         listed as (
           select i.id, i.slug, i.kind, i.name, i.description, i.rarity, i.price_coins, i.plan_required, i.collection_id, i.design, i.asset_id,
                  i.featured, i.stock_limit, i.sold_count, i.sort_order,
                  least(i.available_until, c.ends_at) as ends_at, m.item_id is not null as owned,
                  i.status = 'active'
                    and (i.available_from is null or i.available_from <= now())
                    and (i.available_until is null or i.available_until > now())
                    and (i.collection_id is null
                         or (c.status = 'active' and (c.starts_at is null or c.starts_at <= now()) and (c.ends_at is null or c.ends_at > now())))
                    as on_sale
             from public.shop_items i
             left join public.shop_collections c on c.id = i.collection_id
             left join mine m on m.item_id = i.id)
    select *, coalesce(on_sale, false) and (stock_limit is null or sold_count < stock_limit) as available
      from listed where on_sale or owned
     order by sort_order, name`;
  const [wallet] = await tx<{ balance: number }[]>`select balance from public.coin_wallets where user_id = ${user.id}`;
  return {
    balance: wallet?.balance ?? 0,
    plan: user.plan as Plan,
    collections: collections.map((c) => ({ id: c.id, slug: c.slug, name: c.name, description: c.description, kind: c.kind, endsAt: c.ends_at?.toISOString() ?? null })),
    items: rows.map((r) => ({
      ...toCosmetic(r),
      slug: r.slug,
      description: r.description,
      rarity: r.rarity,
      price: r.price_coins,
      planRequired: r.plan_required,
      collectionId: r.collection_id,
      featured: r.featured,
      endsAt: r.ends_at?.toISOString() ?? null,
      stockLeft: r.stock_limit === null ? null : Math.max(0, r.stock_limit - r.sold_count),
      available: r.available,
      owned: r.owned,
      eligible: (PLAN_RANK[user.plan] ?? 0) >= PLAN_RANK[r.plan_required],
    })),
    equipped: (await equippedFor(tx, [user.id]))[user.id] ?? {},
  };
}

export async function purchaseItem(tx: Tx, itemId: string, expectedPrice: number): Promise<{ balance: number }> {
  try {
    const [row] = await tx<{ result: { purchaseId: string; balance: number } }[]>`select app.shop_purchase(${itemId}, ${expectedPrice}) as result`;
    return { balance: row.result.balance };
  } catch (e) {
    explain(e, {
      TG403: "This item needs a higher plan.",
      TG404: "This item doesn't exist.",
      TG409: "You already own this.",
      TG410: "This item isn't available any more.",
    });
  }
}

// ─── Coins ───────────────────────────────────────────────────────────────────

const PAGE = 30;

export async function coinWallet(tx: Tx, user: SessionUser, cursor: string | null): Promise<CoinWallet> {
  const before = cursor && /^\d{1,18}$/.test(cursor) ? cursor : null;
  const [w] = await tx<{ balance: number; lifetime_earned: string; lifetime_spent: string }[]>`
    select balance, lifetime_earned, lifetime_spent from public.coin_wallets where user_id = ${user.id}`;
  const rows = await tx<{ id: string; amount: number; balance_after: number; kind: CoinEntry["kind"]; note: string; created_at: Date }[]>`
    select id, amount, balance_after, kind, note, created_at from public.coin_transactions
     where user_id = ${user.id} ${before ? tx`and id < ${before}` : tx``}
     order by id desc limit ${PAGE + 1}`;
  const rewards = await tx<CoinReward[]>`
    select plan, interval, coins from public.coin_reward_rules where enabled and coins > 0
     order by array_position(array['premium','club','plus','master'], plan), interval`;
  const page = rows.slice(0, PAGE);
  return {
    balance: w?.balance ?? 0,
    earned: Number(w?.lifetime_earned ?? 0),
    spent: Number(w?.lifetime_spent ?? 0),
    rewards: rewards.map((r) => ({ plan: r.plan, interval: r.interval, coins: r.coins })),
    entries: page.map((r) => ({ id: String(r.id), amount: r.amount, balanceAfter: r.balance_after, kind: r.kind, note: r.note, createdAt: r.created_at.toISOString() })),
    nextCursor: rows.length > PAGE ? String(page[page.length - 1].id) : null,
  };
}

// ─── Quests ──────────────────────────────────────────────────────────────────

export async function listQuests(tx: Tx): Promise<Quest[]> {
  const rows = await tx<{
    id: string; category: QuestCategory; title: string; description: string; metric: QuestMetric; target: number; scope: Quest["scope"];
    reward_coins: number; starts_at: Date | null; ends_at: Date | null; resets_at: Date | null; progress: number; contributed: boolean; claimed_at: Date | null;
  }[]>`select * from app.my_quests()`;
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    title: r.title,
    description: r.description,
    metric: r.metric,
    scope: r.scope,
    target: r.target,
    progress: Math.min(r.progress, r.target),
    contributed: r.contributed,
    reward: r.reward_coins,
    startsAt: r.starts_at?.toISOString() ?? null,
    endsAt: r.ends_at?.toISOString() ?? null,
    resetsAt: r.resets_at?.toISOString() ?? null,
    status: r.claimed_at ? "claimed" : r.progress >= r.target && r.contributed ? "ready" : "open",
    claimedAt: r.claimed_at?.toISOString() ?? null,
  }));
}

export async function claimQuest(tx: Tx, questId: string): Promise<{ coins: number; balance: number }> {
  try {
    const [row] = await tx<{ result: { coins: number; balance: number } }[]>`select app.quest_claim(${questId}) as result`;
    return row.result;
  } catch (e) {
    explain(e, {
      TG404: "This quest doesn't exist.",
      TG409: "You already claimed this reward.",
      TG410: "This quest has ended.",
      TG425: "This quest isn't finished yet.",
    });
  }
}
