import { handler, requireGuardianConsent } from "@/server/api";
import { commentSchema } from "@/lib/validation";
import { getPost, viewerOf } from "@/server/posts";
import { checkText, autoReport } from "@/server/moderation";
import { notify } from "@/server/notify";
import { mediaUrl } from "@/server/storage";
import { notFound, badRequest, forbidden } from "@/server/errors";
import { isStaff } from "@/server/auth";
import type { Comment } from "@/lib/types";
import type { Plan } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const post = await getPost(tx, viewerOf(user), params.id);
    if (!post) throw notFound("Post not found.");
    const rows = await tx<{ id: string; parent_id: string | null; body: string; created_at: Date; author_id: string; nickname: string; avatar_id: string | null; plan: Plan; likes: number; liked: boolean }[]>`
      select c.id, c.parent_id, c.body, c.created_at, c.author_id, pr.nickname, pr.avatar_id, m.plan,
             (select count(*)::int from public.comment_likes cl where cl.comment_id = c.id) as likes,
             exists (select 1 from public.comment_likes cl where cl.comment_id = c.id and cl.user_id = ${user.id}) as liked
        from public.comments c
        join public.profiles pr on pr.user_id = c.author_id
        join public.members m on m.id = c.author_id
       where c.post_id = ${params.id} and c.status = 'visible' and m.status in ('active', 'suspended')
         and (m.is_minor = ${user.isMinor} or c.author_id = ${user.id})
         and not app.is_blocked_between(${user.id}, c.author_id)
       order by c.created_at asc limit 500`;
    const items: Comment[] = rows.map((r) => ({
      id: r.id,
      postId: params.id,
      parentId: r.parent_id,
      body: r.body,
      createdAt: r.created_at.toISOString(),
      author: { id: r.author_id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan },
      canDelete: r.author_id === user.id || post.viewer.isAuthor || isStaff(user),
      likes: r.likes,
      liked: r.liked,
    }));
    return { items };
  });
});

export const POST = handler({ auth: "member", body: commentSchema, limit: "comment" }, async ({ params, user, db, body }) => {
  requireGuardianConsent(user);
  const { flagged } = await checkText(body.body, { context: "comment", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id });
  return db(async (tx) => {
    const post = await getPost(tx, viewerOf(user), params.id);
    if (!post) throw notFound("Post not found.");
    const [age] = await tx<{ author_is_minor: boolean }[]>`select author_is_minor from public.posts where id = ${params.id}`;
    if (age && age.author_is_minor !== user.isMinor && post.author.id !== user.id) {
      throw forbidden(user.isMinor ? "You can like this post, but comments are only open to adults." : "Comments are closed for you on this post.");
    }
    let parentAuthor: string | null = null;
    if (body.parentId) {
      const [parent] = await tx`select author_id, parent_id from public.comments where id = ${body.parentId} and post_id = ${params.id} and status = 'visible'`;
      if (!parent) throw badRequest("The comment you replied to no longer exists.");
      parentAuthor = parent.author_id;
      if (parent.parent_id) body.parentId = parent.parent_id;
    }
    const [c] = await tx<{ id: string; created_at: Date }[]>`
      insert into public.comments (post_id, author_id, parent_id, body)
      values (${params.id}, ${user.id}, ${body.parentId ?? null}, ${body.body}) returning id, created_at`;
    if (flagged) await autoReport(tx, { type: "comment", id: c.id, userId: user.id }, flagged);
    await notify(tx, { userId: post.author.id, type: "comment", actorId: user.id, entityType: "post", entityId: post.id, data: { preview: body.body.slice(0, 80) } });
    if (parentAuthor && parentAuthor !== post.author.id) {
      await notify(tx, { userId: parentAuthor, type: "reply", actorId: user.id, entityType: "post", entityId: post.id, data: { preview: body.body.slice(0, 80) } });
    }
    const comment: Comment = {
      id: c.id,
      postId: params.id,
      parentId: body.parentId ?? null,
      body: body.body,
      createdAt: c.created_at.toISOString(),
      author: { id: user.id, nickname: user.nickname, avatarUrl: mediaUrl(user.avatarId), plan: user.plan },
      canDelete: true,
    };
    return { comment };
  });
});
