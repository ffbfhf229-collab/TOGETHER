import { handler } from "@/server/api";
import { postsThisWeek } from "@/server/posts";
import { PLANS } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ user, db }) => {
  const week = await db((tx) => postsThisWeek(tx, user.id));
  const limit = PLANS[user.plan].postsPerWeek;
  return {
    plan: user.plan,
    used: week.n,
    limit,
    remaining: limit === null ? null : Math.max(0, limit - week.n),
    nextSlotAt: limit !== null && week.n >= limit && week.oldest ? new Date(week.oldest.getTime() + 7 * 86400_000).toISOString() : null,
  };
});
