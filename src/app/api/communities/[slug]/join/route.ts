import { handler, requireGuardianConsent } from "@/server/api";
import { assertAgePolicy } from "@/server/groups";
import { invitedByStaff } from "@/server/invites";
import { notify } from "@/server/notify";
import { notFound, forbidden, badRequest } from "@/server/errors";
import type { AgePolicy } from "@/lib/constants";

export const POST = handler({ auth: "member", limit: "follow" }, async ({ params, user, db }) => {
  requireGuardianConsent(user);
  return db(async (tx) => {
    const [c] = await tx<{ id: string; name: string; visibility: string; age_policy: AgePolicy; status: string }[]>`
      select id, name, visibility, age_policy, status from public.communities where slug = ${params.slug}`;
    if (!c || c.status !== "active") throw notFound("Community not found.");
    assertAgePolicy(c.age_policy, user);
    const [m] = await tx`select status from public.community_members where community_id = ${c.id} and user_id = ${user.id}`;
    if (m?.status === "banned") throw forbidden("You were banned from this community.");
    if (m) return { status: m.status };
    // Private communities: a request, unless an owner or moderator invited this member.
    const status = c.visibility === "private" && !(await invitedByStaff(tx, user.id, "community", c.id)) ? "pending" : "active";
    await tx`insert into public.community_members (community_id, user_id, status) values (${c.id}, ${user.id}, ${status})`;
    if (status === "pending") {
      const mods = await tx<{ user_id: string }[]>`select user_id from public.community_members where community_id = ${c.id} and role in ('owner', 'moderator') and status = 'active'`;
      for (const mod of mods) await notify(tx, { userId: mod.user_id, type: "community_request", actorId: user.id, entityType: "community", entityId: c.id, data: { name: c.name, slug: params.slug } });
    }
    return { status };
  });
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db(async (tx) => {
    const [c] = await tx`select id from public.communities where slug = ${params.slug}`;
    if (!c) throw notFound();
    const [m] = await tx`select role, status from public.community_members where community_id = ${c.id} and user_id = ${user.id}`;
    if (!m) return;
    if (m.role === "owner") throw badRequest("Owners can't leave. Transfer ownership or delete the community.");
    if (m.status === "banned") return;
    await tx`delete from public.community_members where community_id = ${c.id} and user_id = ${user.id}`;
  });
  return { ok: true };
});
