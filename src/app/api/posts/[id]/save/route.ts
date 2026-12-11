import { handler } from "@/server/api";
import { getPost, viewerOf } from "@/server/posts";
import { notFound } from "@/server/errors";

export const POST = handler({ auth: "member", limit: "like" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    if (!(await getPost(tx, viewerOf(user), params.id))) throw notFound("Post not found.");
    await tx`insert into public.saved_posts (user_id, post_id) values (${user.id}, ${params.id}) on conflict do nothing`;
    return { saved: true };
  });
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db((tx) => tx`delete from public.saved_posts where user_id = ${user.id} and post_id = ${params.id}`);
  return { saved: false };
});
