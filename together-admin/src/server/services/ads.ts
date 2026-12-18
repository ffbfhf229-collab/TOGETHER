import "server-only";
import { z } from "zod";
import { sql, tx } from "../db";
import { audit } from "../audit";
import { conflict, notFound, zReason } from "../http";

/**
 * First-party ads shown to FREE members (app migration 0031). The app decides
 * in the database who sees an ad; this console only describes campaigns,
 * switches placements and reads aggregated statistics. There is no revenue
 * figure here on purpose: revenue comes only from real payments (Payments).
 */
type Actor = { adminId: string; ip: string };
export const PLACEMENTS = ["feed", "videos", "friends", "search"] as const;
const STATUSES = ["draft", "active", "paused", "ended"] as const;

export const adsQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(30) });

export async function listAds(query: z.infer<typeof adsQuery>) {
  const s = sql();
  const [placements, campaigns, [totals]] = await Promise.all([
    s`select key, label, enabled, spacing, updated_at from public.ad_placements order by array_position(array['feed','videos','friends','search'], key)`,
    s`
      select c.id, c.name, c.advertiser, c.headline, c.body, c.image_url, c.target_url, c.cta, c.placements, c.starts_at, c.ends_at, c.status,
             c.is_test, c.adults_only, c.daily_cap, c.priority, c.created_at, c.updated_at,
             (c.status = 'active' and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now())) as running,
             coalesce(st.impressions, 0)::int as impressions, coalesce(st.clicks, 0)::int as clicks
      from public.ad_campaigns c
      left join lateral (
        select sum(impressions) as impressions, sum(clicks) as clicks from public.ad_stats_daily
         where campaign_id = c.id and day > current_date - ${query.days}::int) st on true
      order by (c.status = 'active') desc, c.starts_at desc`,
    s<{ impressions: number; clicks: number }[]>`
      select coalesce(sum(impressions), 0)::int as impressions, coalesce(sum(clicks), 0)::int as clicks
        from public.ad_stats_daily where day > current_date - ${query.days}::int`,
  ]);
  return { placements, campaigns, totals, days: query.days };
}

const zDate = z.iso.datetime({ offset: true });

export const campaignInput = z
  .object({
    name: z.string().trim().min(3, "At least 3 characters.").max(80, "At most 80 characters."),
    advertiser: z.string().trim().min(2, "Name the real advertiser.").max(60, "At most 60 characters."),
    headline: z.string().trim().min(3, "At least 3 characters.").max(80, "At most 80 characters."),
    body: z.string().trim().max(200, "At most 200 characters.").default(""),
    imageUrl: z.union([z.string().trim().regex(/^\/[A-Za-z0-9/_.-]+$/, "Use a path on this site, starting with /.").refine((v) => !v.includes(".."), "Use a path on this site.").max(300), z.literal(""), z.null()]).default(null),
    targetUrl: z.string().trim().max(500).regex(/^https:\/\/[^\s/$.?#][^\s]*$/, "Use a full https:// address."),
    cta: z.string().trim().min(2).max(24).default("Learn more"),
    placements: z.array(z.enum(PLACEMENTS)).min(1, "Pick at least one placement.").max(PLACEMENTS.length),
    startsAt: zDate,
    endsAt: z.union([zDate, z.null()]).default(null),
    isTest: z.boolean().default(false),
    adultsOnly: z.boolean().default(true),
    dailyCap: z.number().int().min(1).max(50).default(3),
    priority: z.number().int().min(-100).max(100).default(0),
    reason: zReason,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.endsAt && Date.parse(v.endsAt) <= Date.parse(v.startsAt)) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Must be after the start." });
  });

export async function saveCampaign(id: string | null, v: z.infer<typeof campaignInput>, actor: Actor) {
  const placements = [...new Set(v.placements)];
  const image = v.imageUrl || null;
  return tx(async (t) => {
    let target = id;
    if (id) {
      const [before] = await t<{ name: string; status: string }[]>`select name, status from public.ad_campaigns where id = ${id} for update`;
      if (!before) throw notFound("Campaign not found.");
      await t`update public.ad_campaigns set name = ${v.name}, advertiser = ${v.advertiser}, headline = ${v.headline}, body = ${v.body}, image_url = ${image},
              target_url = ${v.targetUrl}, cta = ${v.cta}, placements = ${placements}, starts_at = ${v.startsAt}, ends_at = ${v.endsAt}, is_test = ${v.isTest},
              adults_only = ${v.adultsOnly}, daily_cap = ${v.dailyCap}, priority = ${v.priority}, updated_at = now()
              where id = ${id}`;
      await audit(t, { ...actor, action: "ads.campaign_updated", targetType: "ad_campaign", targetId: id, reason: v.reason, metadata: { name: v.name, advertiser: v.advertiser, placements, status: before.status } });
    } else {
      const [row] = await t<{ id: string }[]>`
        insert into public.ad_campaigns (name, advertiser, headline, body, image_url, target_url, cta, placements, starts_at, ends_at, status, is_test, adults_only, daily_cap, priority)
        values (${v.name}, ${v.advertiser}, ${v.headline}, ${v.body}, ${image}, ${v.targetUrl}, ${v.cta}, ${placements}, ${v.startsAt}, ${v.endsAt}, 'draft', ${v.isTest}, ${v.adultsOnly}, ${v.dailyCap}, ${v.priority})
        returning id`;
      target = row.id;
      await audit(t, { ...actor, action: "ads.campaign_created", targetType: "ad_campaign", targetId: target, reason: v.reason, metadata: { name: v.name, advertiser: v.advertiser, placements, test: v.isTest } });
    }
    return { ok: true, id: target };
  });
}

export const campaignStatusInput = z.object({ status: z.enum(STATUSES), expected: z.enum(STATUSES), reason: zReason }).strict();

export async function setCampaignStatus(id: string, body: z.infer<typeof campaignStatusInput>, actor: Actor) {
  return tx(async (t) => {
    const [c] = await t<{ status: string; name: string }[]>`select status, name from public.ad_campaigns where id = ${id} for update`;
    if (!c) throw notFound("Campaign not found.");
    if (c.status !== body.expected) throw conflict("This campaign changed in the meantime. Refresh and try again.");
    await t`update public.ad_campaigns set status = ${body.status}, updated_at = now() where id = ${id}`;
    await audit(t, { ...actor, action: `ads.campaign_${body.status}`, targetType: "ad_campaign", targetId: id, reason: body.reason, metadata: { name: c.name, from: c.status, to: body.status } });
    return { ok: true };
  });
}

export async function deleteCampaign(id: string, reason: string, actor: Actor) {
  return tx(async (t) => {
    const [c] = await t<{ status: string; name: string }[]>`select status, name from public.ad_campaigns where id = ${id} for update`;
    if (!c) throw notFound("Campaign not found.");
    const [shown] = await t`select 1 from public.ad_stats_daily where campaign_id = ${id} limit 1`;
    if (c.status !== "draft" || shown) throw conflict("Only drafts that were never shown can be deleted. End this campaign instead, so its statistics stay.");
    await t`delete from public.ad_campaigns where id = ${id}`;
    await audit(t, { ...actor, action: "ads.campaign_deleted", targetType: "ad_campaign", targetId: id, reason, metadata: { name: c.name } });
    return { ok: true };
  });
}

export const placementInput = z
  .object({ enabled: z.boolean(), spacing: z.number().int().min(3).max(50), reason: zReason })
  .strict();

export async function savePlacement(key: string, body: z.infer<typeof placementInput>, actor: Actor) {
  const k = z.enum(PLACEMENTS).parse(key);
  return tx(async (t) => {
    const [before] = await t<{ enabled: boolean; spacing: number }[]>`select enabled, spacing from public.ad_placements where key = ${k} for update`;
    if (!before) throw notFound("Placement not found.");
    await t`update public.ad_placements set enabled = ${body.enabled}, spacing = ${body.spacing}, updated_at = now() where key = ${k}`;
    await audit(t, { ...actor, action: body.enabled === before.enabled ? "ads.placement_updated" : body.enabled ? "ads.placement_enabled" : "ads.placement_disabled", targetType: "ad_placement", targetId: k, reason: body.reason, metadata: { enabled: { from: before.enabled, to: body.enabled }, spacing: { from: before.spacing, to: body.spacing } } });
    return { ok: true };
  });
}
