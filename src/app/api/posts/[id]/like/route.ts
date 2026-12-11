import { handler } from "@/server/api";
import { getPost, viewerOf } from "@/server/posts";
import { notify } from "@/server/notify";
import { notFound } from "@/server/errors";

export const POST = handler({ auth: "member", limit: "like" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const post = await getPost(tx, viewerOf(user), params.id);
    if (!post) throw notFound("Post not found.");
    const inserted = await tx`insert into public.likes (user_id, post_id) values (${user.id}, ${params.id}) on conflict do nothing returning 1`;
    if (inserted.length) await notify(tx, { userId: post.author.id, type: "like", actorId: user.id, entityType: "post", entityId: post.id });
    const [c] = await tx`select like_count from public.posts where id = ${params.id}`;
    return { liked: true, likes: c.like_count };
  });
});

export const DELETE = handler({ auth: "member", limit: "like" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    await tx`delete from public.likes where user_id = ${user.id} and post_id = ${params.id}`;
    const [c] = await tx`select like_count from public.posts where id = ${params.id}`;
    return { liked: false, likes: c?.like_count ?? 0 };
  });
});
