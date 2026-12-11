import { handler } from "@/server/api";
import { getProfile } from "@/server/profiles";
import { selectPosts, viewerOf } from "@/server/posts";
import { notFound, forbidden } from "@/server/errors";

const PAGE = 12;

export const GET = handler({ auth: "member" }, async ({ params, user, db, query }) => {
  const tab = query.get("tab") ?? "posts";
  const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0);
  return db(async (tx) => {
    const profile = await getProfile(tx, user, params.nickname);
    if (!profile) throw notFound();
    const v = viewerOf(user);
    if (tab === "saved") {
      if (!profile.relation.isMe) throw forbidden("Saved posts are private.");
      const items = await selectPosts(tx, v, {
        joinExtra: tx`join public.saved_posts sp on sp.post_id = p.id and sp.user_id = ${user.id}`,
        orderBy: tx`sp.created_at desc`,
        limit: PAGE + 1,
        offset,
      });
      return { items: items.slice(0, PAGE), nextOffset: items.length > PAGE ? offset + PAGE : null };
    }
    if (profile.restricted) return { items: [], nextOffset: null, restricted: true };
    const items = await selectPosts(tx, v, {
      where:
        tab === "teams"
          ? tx`p.author_id = ${profile.id} and p.type in ('teammates','football_team','event_participants')`
          : tx`p.author_id = ${profile.id}`,
      orderBy: tx`(p.id = ${profile.pinnedPostId ?? null}::uuid) desc nulls last, p.created_at desc`,
      limit: PAGE + 1,
      offset,
    });
    return { items: items.slice(0, PAGE), nextOffset: items.length > PAGE ? offset + PAGE : null };
  });
});
