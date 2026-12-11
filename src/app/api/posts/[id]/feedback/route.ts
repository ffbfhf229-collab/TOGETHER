import { z } from "zod";
import { handler } from "@/server/api";
import { notFound, badRequest } from "@/server/errors";

const KINDS = ["not_interested", "less_from_author", "more_like_this", "hide_category"] as const;
const schema = z.object({ kind: z.enum(KINDS) });

/**
 * Feed feedback that the recommender learns from:
 *  - not_interested: hides the post and lowers its creator and topic for a while
 *  - less_from_author: hides the post and stops recommending this creator in "For you"
 *  - more_like_this: keeps the post and raises its creator and topic for a while
 *  - hide_category: hides the post and never recommends its topic (undo in Settings)
 */
export const POST = handler({ auth: "member", body: schema, limit: "like" }, async ({ params, user, db, body }) => {
  if (!z.uuid().safeParse(params.id).success) throw notFound();
  await db(async (tx) => {
    const [p] = await tx<{ author_id: string; category_id: string | null }[]>`select author_id, category_id from public.posts where id = ${params.id}`;
    if (!p) throw notFound("Post not found.");
    if (body.kind === "more_like_this") {
      await tx`insert into public.feed_feedback (user_id, post_id, author_id, category_id, kind)
                values (${user.id}, ${params.id}, ${p.author_id}, ${p.category_id}, 'more_like_this') on conflict do nothing`;
      // Asking for more of something cancels an earlier "not interested" on it.
      await tx`delete from public.feed_feedback where user_id = ${user.id} and post_id = ${params.id} and kind = 'not_interested'`;
      return;
    }
    if (body.kind === "hide_category" && !p.category_id) throw badRequest("This post has no topic to hide.");
    await tx`insert into public.hidden_posts (user_id, post_id) values (${user.id}, ${params.id}) on conflict do nothing`;
    if (body.kind === "hide_category") {
      await tx`insert into public.feed_feedback (user_id, category_id, kind)
                values (${user.id}, ${p.category_id}, 'hide_category') on conflict do nothing`;
    } else if (body.kind === "not_interested") {
      await tx`insert into public.feed_feedback (user_id, post_id, author_id, category_id, kind)
                values (${user.id}, ${params.id}, ${p.author_id}, ${p.category_id}, 'not_interested') on conflict do nothing`;
    } else if (p.author_id !== user.id) {
      await tx`insert into public.feed_feedback (user_id, author_id, kind)
                values (${user.id}, ${p.author_id}, 'less_from_author') on conflict do nothing`;
    }
  });
  return { ok: true };
});

/** Undo feedback on a post: ?kind=less_from_author (default), more_like_this or hide_category. */
export const DELETE = handler({ auth: "member" }, async ({ params, user, db, query }) => {
  if (!z.uuid().safeParse(params.id).success) throw notFound();
  const kind = query.get("kind") ?? "less_from_author";
  if (kind === "more_like_this") {
    await db((tx) => tx`delete from public.feed_feedback where user_id = ${user.id} and kind = 'more_like_this' and post_id = ${params.id}`);
  } else if (kind === "hide_category") {
    await db((tx) => tx`
      delete from public.feed_feedback
       where user_id = ${user.id} and kind = 'hide_category'
         and category_id = (select category_id from public.posts where id = ${params.id})`);
  } else if (kind === "less_from_author") {
    await db((tx) => tx`
      delete from public.feed_feedback
       where user_id = ${user.id} and kind = 'less_from_author'
         and author_id = (select author_id from public.posts where id = ${params.id})`);
  } else {
    throw badRequest("Unknown feedback kind.");
  }
  return { ok: true };
});
