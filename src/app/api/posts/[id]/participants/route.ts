import { handler } from "@/server/api";
import { getPost, viewerOf } from "@/server/posts";
import { mediaUrl } from "@/server/storage";
import { notFound } from "@/server/errors";

/**
 * Who is taking part in an activity. Everyone who can see the post gets the
 * count; the names are only for the host and accepted participants (the
 * people who share the team chat anyway).
 */
export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const post = await getPost(tx, viewerOf(user), params.id);
    if (!post || !post.team) throw notFound("This activity doesn't exist.");
    const insider = post.viewer.isAuthor || post.viewer.application === "accepted";
    if (!insider) return { count: post.counts.accepted, spots: post.team.spots, visible: false, items: [] };
    const rows = await tx<{ id: string; nickname: string; display_name: string | null; avatar_id: string | null; host: boolean }[]>`
      select pr.user_id as id, pr.nickname, pr.display_name, pr.avatar_id, true as host
        from public.profiles pr where pr.user_id = ${post.author.id}
      union all
      select pr.user_id, pr.nickname, pr.display_name, pr.avatar_id, false
        from public.post_applications a join public.profiles pr on pr.user_id = a.applicant_id
       where a.post_id = ${post.id} and a.status = 'accepted'
         and not exists (select 1 from public.blocks b where (b.blocker_id = ${user.id} and b.blocked_id = a.applicant_id) or (b.blocker_id = a.applicant_id and b.blocked_id = ${user.id}))`;
    return {
      count: post.counts.accepted,
      spots: post.team.spots,
      visible: true,
      items: rows.map((r) => ({ id: r.id, nickname: r.nickname, displayName: r.display_name, avatarUrl: mediaUrl(r.avatar_id), host: r.host })),
    };
  });
});
