import { z } from "zod";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { mediaUrl } from "@/server/storage";
import { notify, audit } from "@/server/notify";
import { notFound, forbidden, badRequest } from "@/server/errors";
import type { Plan } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const [c] = await tx<{ id: string; role: string | null; status: string; plan_active: boolean }[]>`
      select id, app.club_role(id) as role, status, plan_active from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    const isManager = c.role === "owner" || c.role === "manager";
    if (!c.role && !(c.status === "verified" && c.plan_active)) throw notFound();
    // Club managers (a verified organisation) see their whole roster; other
    // members only see people of their own age group.
    const rows = await tx<{ id: string; nickname: string; avatar_id: string | null; plan: Plan; role: string; joined_at: Date; is_minor: boolean }[]>`
      select cm.user_id as id, pr.nickname, pr.avatar_id, m.plan, cm.role, cm.joined_at, m.is_minor
        from public.club_members cm
        join public.profiles pr on pr.user_id = cm.user_id
        join public.members m on m.id = cm.user_id
       where cm.club_id = ${c.id} and cm.status = 'active' and m.status in ('active', 'suspended')
         and (${isManager} or cm.role in ('owner', 'manager') or m.is_minor = ${user.isMinor})
         and not app.is_blocked_between(${user.id}, cm.user_id)
       order by case cm.role when 'owner' then 0 when 'manager' then 1 else 2 end, cm.joined_at
       limit 1000`;
    // Pending membership requests, for the people who decide on them.
    const requests = isManager
      ? await tx<{ id: string; nickname: string; avatar_id: string | null; plan: Plan; message: string; joined_at: Date; is_minor: boolean }[]>`
          select cm.user_id as id, pr.nickname, pr.avatar_id, m.plan, cm.message, cm.joined_at, m.is_minor
            from public.club_members cm
            join public.profiles pr on pr.user_id = cm.user_id
            join public.members m on m.id = cm.user_id
           where cm.club_id = ${c.id} and cm.status = 'pending' and m.status = 'active'
             and not app.is_blocked_between(${user.id}, cm.user_id)
           order by cm.joined_at
           limit 300`
      : [];
    return {
      items: rows.map((r) => ({
        id: r.id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan, role: r.role,
        joinedAt: r.joined_at.toISOString(), ageGroup: isManager ? (r.is_minor ? "under_18" : "adult") : undefined,
      })),
      requests: isManager
        ? requests.map((r) => ({
            id: r.id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan, message: r.message,
            requestedAt: r.joined_at.toISOString(), ageGroup: r.is_minor ? "under_18" : "adult",
          }))
        : undefined,
      canManage: isManager,
      myRole: c.role,
    };
  });
});

const schema = z.object({ userId: z.uuid(), action: z.enum(["promote", "demote", "remove", "transfer", "approve", "decline"]) });

export const PATCH = handler({ auth: "member", limit: "manage", body: schema }, async ({ params, user, db, body }) => {
  if (body.userId === user.id) throw badRequest("You can't do that to yourself.");
  const club = await db(async (tx) => {
    const [c] = await tx<{ id: string; name: string; role: string | null }[]>`select id, name, app.club_role(id) as role from public.clubs where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (c.role !== "owner" && c.role !== "manager") throw forbidden("Only the owner and managers manage members.");
    const [t] = await tx<{ role: string; status: "active" | "pending"; is_minor: boolean }[]>`
      select cm.role, cm.status, m.is_minor from public.club_members cm join public.members m on m.id = cm.user_id
       where cm.club_id = ${c.id} and cm.user_id = ${body.userId}`;
    const isRequest = body.action === "approve" || body.action === "decline";
    if (!t || (isRequest ? t.status !== "pending" : t.status !== "active")) {
      throw notFound(isRequest ? "This request was already handled." : "Member not found.");
    }
    if (isRequest) {
      // Declining simply removes the request (managers may delete rows).
      if (body.action === "decline") await tx`delete from public.club_members where club_id = ${c.id} and user_id = ${body.userId} and status = 'pending'`;
      await audit(tx, user.id, `club.member.${body.action}`, { type: "club", id: c.id }, { userId: body.userId });
      return c;
    }
    if (t.role === "owner") throw forbidden("The owner can't be changed here.");
    if (body.action !== "remove" && c.role !== "owner") throw forbidden("Only the owner can change roles.");
    if (t.role === "manager" && c.role !== "owner") throw forbidden("Only the owner can remove managers.");
    switch (body.action) {
      case "promote":
        if (t.is_minor) throw badRequest("Club managers must be at least 18.");
        await tx`update public.club_members set role = 'manager' where club_id = ${c.id} and user_id = ${body.userId}`;
        break;
      case "demote":
        await tx`update public.club_members set role = 'member' where club_id = ${c.id} and user_id = ${body.userId}`;
        break;
      case "remove":
        await tx`delete from public.club_members where club_id = ${c.id} and user_id = ${body.userId}`;
        break;
      case "transfer": {
        if (t.is_minor) throw badRequest("Club owners must be at least 18.");
        // The new owner has to be verified again by the TOGETHER team.
        throw badRequest("Ownership transfers need a new verification. Contact support from Settings → Help, and the new owner will be asked to verify.");
      }
    }
    if (body.action === "promote") {
      await notify(tx, { userId: body.userId, type: "club_status", actorId: user.id, entityType: "club", entityId: c.id, data: { name: c.name, slug: params.slug, role: "manager" } });
    }
    await audit(tx, user.id, `club.member.${body.action}`, { type: "club", id: c.id }, { userId: body.userId });
    return c;
  });
  if (body.action === "approve") {
    // Row-level security lets only the owner update memberships; managers may
    // approve too, so the role check above is followed by a system update.
    await asSystem(async (s) => {
      const [done] = await s`
        update public.club_members set status = 'active', role = 'member', joined_at = now(), message = ''
         where club_id = ${club.id} and user_id = ${body.userId} and status = 'pending'
         returning 1`;
      if (!done) throw notFound("This request was already handled.");
      await notify(s, { userId: body.userId, type: "club_approved", actorId: user.id, entityType: "club", entityId: club.id, data: { name: club.name, slug: params.slug } });
    }, user.id);
  }
  return { ok: true };
});
