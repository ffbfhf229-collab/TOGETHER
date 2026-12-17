import { z } from "zod";
import { handler } from "@/server/api";
import { getPost, viewerOf } from "@/server/posts";
import { badRequest, forbidden, notFound } from "@/server/errors";

const schema = z.object({ commentId: z.uuid() });

/** The asker marks the answer that helped. One per question; picking another replaces it. */
export const POST = handler({ auth: "member", limit: "settings", body: schema }, async ({ params, user, db, body }) => {
  return db(async (tx) => {
    const post = await getPost(tx, viewerOf(user), params.id);
    if (!post || post.type !== "question") throw notFound("Question not found.");
    if (!post.viewer.isAuthor) throw forbidden("Only the person who asked can accept an answer.");
    const [answer] = await tx<{ author_id: string }[]>`
      select author_id from public.comments
       where id = ${body.commentId} and post_id = ${params.id} and parent_id is null and status = 'visible'`;
    if (!answer) throw badRequest("Pick an answer to this question.");
    if (answer.author_id === user.id) throw badRequest("You can't accept your own answer.");
    await tx`update public.posts set accepted_comment_id = ${body.commentId} where id = ${params.id} and author_id = ${user.id}`;
    return { acceptedCommentId: body.commentId };
  });
});

export const DELETE = handler({ auth: "member", limit: "settings" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const post = await getPost(tx, viewerOf(user), params.id);
    if (!post || post.type !== "question") throw notFound("Question not found.");
    if (!post.viewer.isAuthor) throw forbidden("Only the person who asked can change the accepted answer.");
    await tx`update public.posts set accepted_comment_id = null where id = ${params.id} and author_id = ${user.id}`;
    return { acceptedCommentId: null };
  });
});
