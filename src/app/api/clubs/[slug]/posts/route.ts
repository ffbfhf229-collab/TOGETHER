import { handler } from "@/server/api";
import { selectPosts, viewerOf } from "@/server/posts";
import { notFound } from "@/server/errors";

const PAGE = 12;

export const GET = handler({ auth: "member" }, async ({ params, user, db, query }) => {
  const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0);
  return db(async (tx) => {
    const [c] = await tx<{ id: string }[]>`select id from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    const items = await selectPosts(tx, viewerOf(user), {
      where: tx`p.club_id = ${c.id}`,
      orderBy: tx`p.created_at desc`,
      limit: PAGE + 1,
      offset,
    });
    return { items: items.slice(0, PAGE), nextOffset: items.length > PAGE ? offset + PAGE : null };
  });
});
