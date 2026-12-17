import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { sql, tx } from "../db";
import { audit } from "../audit";
import { badRequest, conflict, notFound, zReason } from "../http";
import { QUEST_CATEGORIES, QUEST_METRICS, type QuestCategory, type QuestMetric } from "../../../../src/lib/shop";

/**
 * Quests shown in the app's Shop. Progress is always counted from real rows
 * (app.quest_metric) and paid out once per period by app.quest_claim, so the
 * rules here only describe a quest: they can't pay anybody directly.
 */
type Actor = { adminId: string; ip: string };
const CATEGORIES = Object.keys(QUEST_CATEGORIES) as [QuestCategory, ...QuestCategory[]];
const METRICS = Object.keys(QUEST_METRICS) as [QuestMetric, ...QuestMetric[]];
const STATUSES = ["draft", "active", "retired"] as const;

/** Category decides who counts and how often it renews; the few free choices are checked here and in the database. */
export function questShape(category: QuestCategory, cadence: "once" | "daily" | "weekly") {
  const scope = category === "community" ? "shared" : "personal";
  const fixed = category === "daily" ? "daily" : category === "weekly" ? "weekly" : category === "special" ? "once" : cadence;
  return { scope, cadence: fixed } as const;
}

export const questQuery = z.object({
  status: z.enum(["all", ...STATUSES]).default("all"),
  category: z.enum(["all", ...CATEGORIES]).default("all"),
});

export async function listQuests(query: z.infer<typeof questQuery>) {
  const s = sql();
  const [items, [stats]] = await Promise.all([
    s`
      select q.id, q.slug, q.category, q.title, q.description, q.metric, q.target, q.scope, q.cadence, q.reward_coins, q.starts_at, q.ends_at,
             q.status, q.sort_order, q.updated_at,
             coalesce(c.claims, 0)::int as claims, coalesce(c.coins, 0)::float8 as coins_paid, coalesce(c.week, 0)::int as claims_week, coalesce(c.members, 0)::int as members
      from public.quests q
      left join lateral (
        select count(*) as claims, sum(coins) as coins, count(*) filter (where created_at > now() - interval '7 days') as week, count(distinct user_id) as members
        from public.quest_claims where quest_id = q.id) c on true
      where (${query.status} = 'all' or q.status = ${query.status}) and (${query.category} = 'all' or q.category = ${query.category})
      order by array_position(array['daily','weekly','special','community','limited'], q.category), q.sort_order, q.created_at`,
    s<{ active: number; claims_week: number; coins_week: number }[]>`
      select (select count(*)::int from public.quests where status = 'active' and (ends_at is null or ends_at > now())) as active,
             count(*)::int as claims_week, coalesce(sum(coins), 0)::float8 as coins_week
      from public.quest_claims where created_at > now() - interval '7 days'`,
  ]);
  return { items, stats };
}

const zDate = z.union([z.iso.datetime({ offset: true }), z.null()]).default(null);

export const questInput = z
  .object({
    category: z.enum(CATEGORIES),
    title: z.string().trim().min(3, "At least 3 characters.").max(80, "At most 80 characters."),
    description: z.string().trim().max(300, "At most 300 characters.").default(""),
    metric: z.enum(METRICS),
    target: z.number().int("Use a whole number.").min(1, "At least 1.").max(1_000_000),
    cadence: z.enum(["once", "daily", "weekly"]).default("once"),
    reward: z.number().int("Use whole Coins.").min(1, "At least 1 Coin.").max(100_000, "At most 100,000 Coins."),
    startsAt: zDate,
    endsAt: zDate,
    sortOrder: z.number().int().min(-100_000).max(100_000).default(0),
    reason: zReason,
  })
  .strict()
  .superRefine((v, ctx) => {
    const { scope, cadence } = questShape(v.category, v.cadence);
    if (v.category === "limited" && !v.endsAt) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "A limited-time quest needs an end." });
    if (v.startsAt && v.endsAt && Date.parse(v.endsAt) <= Date.parse(v.startsAt)) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Must be after the start." });
    if (v.metric === "profile_steps" && (v.target > 4 || scope !== "personal" || cadence !== "once")) {
      ctx.addIssue({ code: "custom", path: ["metric"], message: "Profile steps work only once per member, with a target of 1 to 4." });
    }
  });

export async function saveQuest(id: string | null, v: z.infer<typeof questInput>, actor: Actor) {
  const { scope, cadence } = questShape(v.category, v.cadence);
  return tx(async (t) => {
    let target = id;
    if (id) {
      const [before] = await t<{ category: string; metric: string; scope: string; cadence: string; reward_coins: number; target: number }[]>`
        select category, metric, scope, cadence, reward_coins, target from public.quests where id = ${id} for update`;
      if (!before) throw notFound("Quest not found.");
      const [claimed] = await t`select 1 from public.quest_claims where quest_id = ${id} limit 1`;
      // Claims are stored per period; changing what or how often is counted would let members claim twice.
      if (claimed && (before.metric !== v.metric || before.cadence !== cadence || before.scope !== scope)) {
        throw badRequest("Members already claimed this quest, so what it counts and how often it renews can't change. Retire it and create a new one.", { metric: "Already claimed" });
      }
      await t`update public.quests set category = ${v.category}, title = ${v.title}, description = ${v.description}, metric = ${v.metric}, target = ${v.target},
              scope = ${scope}, cadence = ${cadence}, reward_coins = ${v.reward}, starts_at = ${v.startsAt}, ends_at = ${v.endsAt}, sort_order = ${v.sortOrder}
              where id = ${id}`;
      await audit(t, { ...actor, action: "quests.updated", targetType: "quest", targetId: id, reason: v.reason, metadata: { title: v.title, reward: { from: before.reward_coins, to: v.reward }, target: { from: before.target, to: v.target } } });
    } else {
      const base = v.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "quest";
      const slug = `${base.length >= 2 ? base : "quest"}-${randomBytes(3).toString("hex")}`;
      const [row] = await t<{ id: string }[]>`
        insert into public.quests (slug, category, title, description, metric, target, scope, cadence, reward_coins, starts_at, ends_at, status, sort_order)
        values (${slug}, ${v.category}, ${v.title}, ${v.description}, ${v.metric}, ${v.target}, ${scope}, ${cadence}, ${v.reward}, ${v.startsAt}, ${v.endsAt}, 'draft', ${v.sortOrder})
        returning id`;
      target = row.id;
      await audit(t, { ...actor, action: "quests.created", targetType: "quest", targetId: target, reason: v.reason, metadata: { title: v.title, category: v.category, metric: v.metric, target: v.target, reward: v.reward } });
    }
    return { ok: true, id: target };
  });
}

export const questStatusInput = z.object({ status: z.enum(STATUSES), expected: z.enum(STATUSES), reason: zReason }).strict();

export async function setQuestStatus(id: string, body: z.infer<typeof questStatusInput>, actor: Actor) {
  return tx(async (t) => {
    const [q] = await t<{ status: string; title: string }[]>`select status, title from public.quests where id = ${id} for update`;
    if (!q) throw notFound("Quest not found.");
    if (q.status !== body.expected) throw conflict("This quest changed in the meantime. Refresh and try again.");
    if (body.status === "draft") {
      const [claimed] = await t`select 1 from public.quest_claims where quest_id = ${id} limit 1`;
      if (claimed) throw conflict("Members already claimed this quest. Retire it instead.");
    }
    await t`update public.quests set status = ${body.status} where id = ${id}`;
    await audit(t, { ...actor, action: `quests.${body.status === "active" ? "published" : body.status === "retired" ? "retired" : "unpublished"}`, targetType: "quest", targetId: id, reason: body.reason, metadata: { title: q.title, from: q.status, to: body.status } });
    return { ok: true };
  });
}

export async function deleteQuest(id: string, reason: string, actor: Actor) {
  return tx(async (t) => {
    const [q] = await t<{ status: string; title: string }[]>`select status, title from public.quests where id = ${id} for update`;
    if (!q) throw notFound("Quest not found.");
    const [claimed] = await t`select 1 from public.quest_claims where quest_id = ${id} limit 1`;
    if (claimed || q.status !== "draft") throw conflict("Only drafts nobody claimed can be deleted. Retire this quest instead.");
    await t`delete from public.quests where id = ${id}`;
    await audit(t, { ...actor, action: "quests.deleted", targetType: "quest", targetId: id, reason, metadata: { title: q.title } });
    return { ok: true };
  });
}
