import type { Tx } from "@/server/db";
import { handler } from "@/server/api";
import { getPost, viewerOf } from "@/server/posts";
import { notFound } from "@/server/errors";

/** Likes on comments and answers. Only on comments the member can see. */
async function visibleComment(tx: Tx, user: Parameters<typeof viewerOf>[0], id: string) {
  const [c] = await tx<{ post_id: string }[]>`select post_id from public.comments where id = ${id} and status = 'visible'`;
  if (!c || !(await getPost(tx, viewerOf(user), c.post_id))) throw notFound("Comment not found.");
}
const count = async (tx: Tx, id: string) => (await tx<{ n: number }[]>`select count(*)::int as n from public.comment_likes where comment_id = ${id}`)[0].n;

export const POST = handler({ auth: "member", limit: "like" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    await visibleComment(tx, user, params.id);
    await tx`insert into public.comment_likes (comment_id, user_id) values (${params.id}, ${user.id}) on conflict do nothing`;
    return { liked: true, likes: await count(tx, params.id) };
  });
});

export const DELETE = handler({ auth: "member", limit: "like" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    await tx`delete from public.comment_likes where comment_id = ${params.id} and user_id = ${user.id}`;
    return { liked: false, likes: await count(tx, params.id) };
  });
});
