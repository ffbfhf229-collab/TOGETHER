import { handler, requireGuardianConsent } from "@/server/api";
import { clubJoinSchema } from "@/lib/validation";
import { checkText } from "@/server/moderation";
import { notify } from "@/server/notify";
import { notFound, badRequest } from "@/server/errors";
import { invitedByStaff } from "@/server/invites";

/**
 * Join a club. Open clubs let members in straight away; clubs that review
 * members ("approval") get a pending request that the owner or a manager
 * approves on the club's manage page.
 */
export const POST = handler({ auth: "member", limit: "follow", body: clubJoinSchema }, async ({ params, user, db, body }) => {
  requireGuardianConsent(user);
  if (body.message) await checkText(body.message, { context: "post", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id, field: "message" });
  return db(async (tx) => {
    const [c] = await tx<{ id: string; name: string; owner_id: string | null; status: string; plan_active: boolean; membership_mode: "open" | "approval"; mine: "active" | "pending" | null }[]>`
      select id, name, owner_id, status, plan_active, membership_mode,
             (select cm.status from public.club_members cm where cm.club_id = clubs.id and cm.user_id = ${user.id}) as mine
        from public.clubs where slug = ${params.slug}`;
    if (!c || c.status !== "verified" || !c.plan_active) throw notFound("This club is not open for members right now.");
    if (c.mine) return { status: c.mine };
    // Clubs that review members: an invitation from the owner or a manager counts as approval.
    const pending = c.membership_mode === "approval" && !(await invitedByStaff(tx, user.id, "club", c.id));
    const [inserted] = await tx`
      insert into public.club_members (club_id, user_id, status, message)
      values (${c.id}, ${user.id}, ${pending ? "pending" : "active"}, ${pending ? body.message : ""})
      on conflict do nothing returning 1`;
    if (inserted) {
      if (pending) {
        const staff = await tx<{ user_id: string }[]>`
          select user_id from public.club_members where club_id = ${c.id} and status = 'active' and role in ('owner', 'manager')`;
        for (const s of staff) {
          await notify(tx, { userId: s.user_id, type: "club_request", actorId: user.id, entityType: "club", entityId: c.id, data: { name: c.name, slug: params.slug } });
        }
      } else if (c.owner_id) {
        await notify(tx, { userId: c.owner_id, type: "club_join", actorId: user.id, entityType: "club", entityId: c.id, data: { name: c.name, slug: params.slug } });
      }
    }
    return { status: pending ? "pending" : "active" };
  });
});

/** Leave the club, or withdraw a pending request. */
export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db(async (tx) => {
    const [c] = await tx`select id, app.club_role(id) as role from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (c.role === "owner") throw badRequest("The owner can't leave the club. Transfer ownership first.");
    await tx`delete from public.club_members where club_id = ${c.id} and user_id = ${user.id}`;
  });
  return { ok: true };
});
