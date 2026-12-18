import { handler } from "@/server/api";
import { adQuery, serveAds } from "@/server/ads";

/**
 * Ads for one browsing placement. Empty for ad-free plans, disabled placements
 * and when no campaign runs. Never cached: the answer depends on the member.
 */
export const GET = handler({ limit: "general" }, async ({ user, db, query }) => {
  const q = adQuery.parse({ placement: query.get("placement"), count: query.get("count") ?? undefined });
  return db((tx) => serveAds(tx, user.plan, q.placement, q.count));
});
