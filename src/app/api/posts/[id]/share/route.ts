import { handler } from "@/server/api";
import { getPost, viewerOf } from "@/server/posts";
import { asSystem } from "@/server/db";
import { notFound } from "@/server/errors";

export const POST = handler({ auth: "member", limit: "like" }, async ({ params, user, db }) => {
  const post = await db((tx) => getPost(tx, viewerOf(user), params.id));
  if (!post) throw notFound();
  const [row] = await asSystem((tx) => tx`update public.posts set share_count = share_count + 1 where id = ${params.id} returning share_count`);
  return { shares: row.share_count };
});
