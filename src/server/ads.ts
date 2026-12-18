import "server-only";
import { z } from "zod";
import type { Tx } from "./db";
import type { Plan } from "@/lib/plans";
import { isAdFree } from "@/lib/plans";
import { idSchema } from "@/lib/validation";

/**
 * First-party ads for FREE members (migration 0031). The database decides who
 * gets an ad (app.ad_serve / app.ad_track check the member's plan, age group,
 * the placement switch, campaign dates and the daily cap); the plan check here
 * only saves a query. Ads never go to chats, sign-in, security or account
 * screens: those placements don't exist.
 */
export const AD_PLACEMENTS = ["feed", "videos", "friends", "search"] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];

export type Ad = {
  id: string;
  advertiser: string;
  headline: string;
  body: string;
  imageUrl: string | null;
  targetUrl: string;
  cta: string;
  /** Shown as "Test ad": a placement check, not a real advertiser. */
  isTest: boolean;
};

export const adQuery = z.object({
  placement: z.enum(AD_PLACEMENTS),
  count: z.coerce.number().int().min(1).max(3).default(1),
});

export const adTrackInput = z
  .object({
    campaignId: idSchema,
    placement: z.enum(AD_PLACEMENTS),
    kind: z.enum(["impression", "click"]),
  })
  .strict();

export async function serveAds(tx: Tx, plan: Plan, placement: AdPlacement, count: number) {
  if (isAdFree(plan)) return { ads: [] as Ad[], spacing: null };
  const rows = await tx<
    { id: string; advertiser: string; headline: string; body: string; image_url: string | null; target_url: string; cta: string; is_test: boolean; spacing: number }[]
  >`select * from app.ad_serve(${placement}, ${count})`;
  return {
    ads: rows.map((r): Ad => ({ id: r.id, advertiser: r.advertiser, headline: r.headline, body: r.body, imageUrl: r.image_url, targetUrl: r.target_url, cta: r.cta, isTest: r.is_test })),
    spacing: rows[0]?.spacing ?? null,
  };
}

export async function trackAd(tx: Tx, plan: Plan, input: z.infer<typeof adTrackInput>) {
  if (isAdFree(plan)) return { counted: false };
  const [row] = await tx<{ counted: boolean }[]>`select app.ad_track(${input.campaignId}, ${input.placement}, ${input.kind}) as counted`;
  return { counted: Boolean(row?.counted) };
}
