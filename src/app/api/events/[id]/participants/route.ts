import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";
import { notFound, forbidden } from "@/server/errors";
import type { Plan } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const [e] = await tx<{ id: string; club_id: string | null; can_manage: boolean }[]>`
      select e.id, e.club_id,
             (e.creator_id = ${user.id}
               or (e.club_id is not null and app.club_role(e.club_id) in ('owner', 'manager'))
               or (e.community_id is not null and app.community_role(e.community_id) in ('owner', 'moderator'))) as can_manage
        from public.events e where e.id = ${params.id}`;
    if (!e) throw notFound();
    if (!e.can_manage) throw forbidden("Only organisers can see the participant list.");
    // Verified clubs see their full list; community organisers only see their own age group.
    const rows = await tx<{ id: string; nickname: string; avatar_id: string | null; plan: Plan; created_at: Date; is_minor: boolean }[]>`
      select p.user_id as id, pr.nickname, pr.avatar_id, m.plan, p.created_at, m.is_minor
        from public.event_participants p
        join public.profiles pr on pr.user_id = p.user_id
        join public.members m on m.id = p.user_id
       where p.event_id = ${e.id} and p.status = 'registered'
         and (${!!e.club_id} or m.is_minor = ${user.isMinor})
       order by p.created_at`;
    const [{ n }] = await tx`select count(*)::int as n from public.event_participants where event_id = ${e.id} and status = 'registered'`;
    return {
      items: rows.map((r) => ({ id: r.id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan, registeredAt: r.created_at.toISOString(), ageGroup: e.club_id ? (r.is_minor ? "under_18" : "adult") : undefined })),
      total: n,
      hidden: n - rows.length,
    };
  });
});
