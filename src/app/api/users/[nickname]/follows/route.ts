import { handler } from "@/server/api";
import { getProfile } from "@/server/profiles";
import { mediaUrl } from "@/server/storage";
import { notFound } from "@/server/errors";
import type { Plan } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ params, user, db, query }) => {
  const followers = query.get("type") !== "following";
  return db(async (tx) => {
    const profile = await getProfile(tx, user, params.nickname);
    if (!profile) throw notFound();
    if (profile.restricted) return { items: [], restricted: true };
    const rows = await tx<{ id: string; nickname: string; avatar_id: string | null; plan: Plan }[]>`
      select pr.user_id as id, pr.nickname, pr.avatar_id, m.plan
        from public.follows f
        join public.profiles pr on pr.user_id = (case when ${followers} then f.follower_id else f.followee_id end)
        join public.members m on m.id = pr.user_id
       where (case when ${followers} then f.followee_id else f.follower_id end) = ${profile.id}
         and m.status = 'active' and (m.is_minor = ${user.isMinor} or ${profile.relation.isMe})
         and not app.is_blocked_between(${user.id}, pr.user_id)
       order by f.created_at desc limit 200`;
    return { items: rows.map((r) => ({ id: r.id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan })) };
  });
});
