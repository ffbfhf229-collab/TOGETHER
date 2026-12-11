import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";
import type { Plan } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ user, db }) => {
  const rows = await db((tx) => tx<{ id: string; nickname: string; avatar_id: string | null; plan: Plan; city: string | null; show_city: boolean; since: Date; last_active_at: Date; show_online: boolean }[]>`
    select pr.user_id as id, pr.nickname, pr.avatar_id, m.plan, pr.city, coalesce(ps.show_city, true) as show_city, f.created_at as since,
           m.last_active_at, coalesce(ps.show_online, true) as show_online
      from public.friendships f
      join public.profiles pr on pr.user_id = case when f.user_a = ${user.id} then f.user_b else f.user_a end
      join public.members m on m.id = pr.user_id
      left join public.user_privacy_settings ps on ps.user_id = pr.user_id
     where ${user.id} in (f.user_a, f.user_b) and m.status in ('active', 'suspended')
     order by pr.nickname`);
  return {
    items: rows.map((r) => ({
      id: r.id,
      nickname: r.nickname,
      avatarUrl: mediaUrl(r.avatar_id),
      plan: r.plan,
      city: r.show_city ? r.city : null,
      since: r.since.toISOString(),
      online: r.show_online && Date.now() - r.last_active_at.getTime() < 10 * 60_000,
    })),
  };
});
