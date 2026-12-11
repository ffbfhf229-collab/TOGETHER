import { z } from "zod";
import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";
import { notify, audit } from "@/server/notify";
import { notFound, forbidden, badRequest } from "@/server/errors";
import type { Plan } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ params, user, db, query }) => {
  const status = query.get("status") === "pending" ? "pending" : query.get("status") === "banned" ? "banned" : "active";
  return db(async (tx) => {
    const [c] = await tx`select id, visibility, app.community_role(id) as role from public.communities where slug = ${params.slug}`;
    if (!c) throw notFound();
    const isMod = ["owner", "moderator"].includes(c.role);
    if (status !== "active" && !isMod) throw forbidden();
    if (c.visibility === "private" && !c.role) throw forbidden("This community is private.");
    const rows = await tx<{ id: string; nickname: string; avatar_id: string | null; plan: Plan; role: string; status: string; muted_until: Date | null; joined_at: Date }[]>`
      select cm.user_id as id, pr.nickname, pr.avatar_id, m.plan, cm.role, cm.status, cm.muted_until, cm.joined_at
        from public.community_members cm
        join public.profiles pr on pr.user_id = cm.user_id
        join public.members m on m.id = cm.user_id
       where cm.community_id = ${c.id} and cm.status = ${status}
         and (m.is_minor = ${user.isMinor} or cm.user_id = ${user.id} or ${isMod && status !== "active"})
         and not app.is_blocked_between(${user.id}, cm.user_id)
       order by case cm.role when 'owner' then 0 when 'moderator' then 1 else 2 end, cm.joined_at
       limit 500`;
    return {
      items: rows.map((r) => ({
        id: r.id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan, role: r.role, status: r.status,
        mutedUntil: r.muted_until?.toISOString() ?? null, joinedAt: r.joined_at.toISOString(),
      })),
      canManage: isMod,
      myRole: c.role,
    };
  });
});

const schema = z.object({
  userId: z.uuid(),
  action: z.enum(["approve", "reject", "promote", "demote", "mute", "unmute", "ban", "unban", "kick", "transfer"]),
  hours: z.number().int().min(1).max(24 * 30).optional(),
});

export const PATCH = handler({ auth: "member", limit: "manage", body: schema }, async ({ params, user, db, body }) => {
  await db(async (tx) => {
    const [c] = await tx<{ id: string; name: string; role: string }[]>`select id, name, app.community_role(id) as role from public.communities where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (!["owner", "moderator"].includes(c.role)) throw forbidden("Only owners and moderators manage members.");
    const [target] = await tx<{ role: string; status: string }[]>`select role, status from public.community_members where community_id = ${c.id} and user_id = ${body.userId}`;
    if (!target) throw notFound("Member not found.");
    if (body.userId === user.id) throw badRequest("You can't do that to yourself.");
    if (target.role === "owner") throw forbidden("The owner can't be moderated.");
    const ownerOnly = ["promote", "demote", "transfer"].includes(body.action);
    if (ownerOnly && c.role !== "owner") throw forbidden("Only the owner can change roles.");
    if (target.role === "moderator" && c.role !== "owner") throw forbidden("Only the owner can moderate moderators.");
    switch (body.action) {
      case "approve":
        await tx`update public.community_members set status = 'active', joined_at = now() where community_id = ${c.id} and user_id = ${body.userId} and status = 'pending'`;
        await notify(tx, { userId: body.userId, type: "community_approved", actorId: user.id, entityType: "community", entityId: c.id, data: { name: c.name, slug: params.slug } });
        break;
      case "reject":
      case "kick":
        await tx`delete from public.community_members where community_id = ${c.id} and user_id = ${body.userId}`;
        break;
      case "promote":
        await tx`update public.community_members set role = 'moderator' where community_id = ${c.id} and user_id = ${body.userId} and status = 'active'`;
        await notify(tx, { userId: body.userId, type: "community_role", actorId: user.id, entityType: "community", entityId: c.id, data: { name: c.name, slug: params.slug, role: "moderator" } });
        break;
      case "demote":
        await tx`update public.community_members set role = 'member' where community_id = ${c.id} and user_id = ${body.userId}`;
        break;
      case "mute":
        await tx`update public.community_members set muted_until = now() + make_interval(hours => ${body.hours ?? 24}) where community_id = ${c.id} and user_id = ${body.userId}`;
        break;
      case "unmute":
        await tx`update public.community_members set muted_until = null where community_id = ${c.id} and user_id = ${body.userId}`;
        break;
      case "ban":
        await tx`update public.community_members set status = 'banned', role = 'member' where community_id = ${c.id} and user_id = ${body.userId}`;
        break;
      case "unban":
        await tx`delete from public.community_members where community_id = ${c.id} and user_id = ${body.userId} and status = 'banned'`;
        break;
      case "transfer":
        if (target.status !== "active") throw badRequest("Transfer ownership to an active member.");
        await tx`update public.community_members set role = 'owner' where community_id = ${c.id} and user_id = ${body.userId}`;
        await tx`update public.community_members set role = 'moderator' where community_id = ${c.id} and user_id = ${user.id}`;
        await tx`update public.communities set owner_id = ${body.userId} where id = ${c.id}`;
        break;
    }
    await audit(tx, user.id, `community.${body.action}`, { type: "community", id: c.id }, { userId: body.userId });
  });
  return { ok: true };
});
