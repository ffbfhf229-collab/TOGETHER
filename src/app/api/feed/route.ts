import { handler } from "@/server/api";
import { followingFeed, viewerOf } from "@/server/posts";
import { forYouFeed, nearbyFeed, trendingFeed } from "@/server/ranking";
import { isFeedKind } from "@/lib/constants";

const PAGE = 8;

export const GET = handler({ auth: "member" }, async ({ user, db, query }) => {
  const rawTab = query.get("tab");
  const tab = rawTab === "following" || rawTab === "nearby" || rawTab === "trending" ? rawTab : "foryou";
  const rawKind = query.get("kind");
  const kind = isFeedKind(rawKind) ? rawKind : "all";
  const offset = Math.max(0, Math.min(2000, Number(query.get("offset") ?? 0) || 0));
  const beforeRaw = query.get("before");
  const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? new Date(beforeRaw) : new Date();
  const opts = { offset, limit: PAGE + 1, before, kind };
  const { items, city } = await db(async (tx) => {
    const v = viewerOf(user);
    if (tab === "nearby") {
      const r = await nearbyFeed(tx, v, opts);
      return { items: r.posts, city: r.city };
    }
    const fn = tab === "following" ? followingFeed : tab === "trending" ? trendingFeed : forYouFeed;
    return { items: await fn(tx, v, opts), city: undefined };
  });
  return {
    items: items.slice(0, PAGE),
    nextOffset: items.length > PAGE ? offset + PAGE : null,
    before: before.toISOString(),
    // Nearby: the city matched, or null when the profile has none.
    ...(tab === "nearby" ? { city } : {}),
  };
});
