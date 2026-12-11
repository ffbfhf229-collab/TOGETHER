import { handler } from "@/server/api";
import { getProfile } from "@/server/profiles";
import { clubSelect, toClub, type ClubRow } from "@/server/groups";
import { notFound } from "@/server/errors";

/** Verified clubs the member belongs to, if their privacy settings let you see them. */
export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const profile = await getProfile(tx, user, params.nickname);
    if (!profile) throw notFound();
    if (!profile.sections.clubs) return { items: [], hidden: true };
    // clubSelect has its own column list, so the member's role is added around it.
    const rows = await tx<(ClubRow & { member_role: string })[]>`
      select c.*, tr.member_role
        from (${clubSelect(tx, user.id)}) c
        join lateral (
          select coalesce(
                   (select tm.role from public.club_members tm
                     where tm.club_id = c.id and tm.user_id = ${profile.id} and tm.status = 'active'),
                   (select 'owner' from public.clubs o where o.id = c.id and o.owner_id = ${profile.id})
                 ) as member_role
        ) tr on tr.member_role is not null
       where c.status = 'verified' and c.plan_active
       order by (tr.member_role = 'owner') desc, c.name
       limit 50`;
    return { items: rows.map((r) => ({ club: toClub(r), role: r.member_role })), hidden: false };
  });
});
