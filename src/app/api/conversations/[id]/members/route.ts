import { z } from "zod";
import { handler } from "@/server/api";
import { conversationAccess } from "@/server/chats";
import { notify } from "@/server/notify";
import { forbidden, badRequest } from "@/server/errors";

/** Add friends to a group (owner/admin). */
export const POST = handler({ auth: "member", limit: "groupInvite", body: z.object({ userIds: z.array(z.uuid()).min(1).max(20) }) }, async ({ params, user, db, body }) => {
  await db(async (tx) => {
    const { conv, member } = await conversationAccess(tx, user, params.id);
    if (conv.kind !== "group" || !member || !["owner", "admin"].includes(member.role)) throw forbidden("Only the group owner can add people.");
    const [count] = await tx`select count(*)::int as n from public.conversation_members where conversation_id = ${conv.id}`;
    if (count.n + body.userIds.length > 50) throw badRequest("Groups can have up to 50 members.");
    const ok = await tx<{ id: string }[]>`
      select m.id from public.members m
       where m.id = any(${body.userIds}::uuid[]) and m.status = 'active' and m.is_minor = ${user.isMinor}
         and exists (select 1 from public.friendships f where f.user_a = least(m.id, ${user.id}::uuid) and f.user_b = greatest(m.id, ${user.id}::uuid))
         and not app.is_blocked_between(m.id, ${user.id})`;
    if (ok.length !== new Set(body.userIds).size) throw forbidden("You can only add your friends.");
    for (const { id } of ok) {
      const added = await tx`insert into public.conversation_members (conversation_id, user_id) values (${conv.id}, ${id}) on conflict do nothing returning 1`;
      if (added.length) await notify(tx, { userId: id, type: "group_added", actorId: user.id, entityType: "conversation", entityId: conv.id, data: { title: conv.title } });
    }
  });
  return { ok: true };
});

/** Leave a group, or (owner/admin) remove someone with ?user=<id>. */
export const DELETE = handler({ auth: "member" }, async ({ params, user, db, query }) => {
  const target = query.get("user") ?? user.id;
  if (!z.uuid().safeParse(target).success) throw badRequest("Invalid member.");
  await db(async (tx) => {
    const { conv, member } = await conversationAccess(tx, user, params.id);
    if (conv.kind !== "group") throw badRequest("Only group chats can be left.");
    if (target !== user.id && (!member || !["owner", "admin"].includes(member.role))) throw forbidden();
    await tx`delete from public.conversation_members where conversation_id = ${conv.id} and user_id = ${target}`;
    const [nick] = await tx`select nickname from public.profiles where user_id = ${target}`;
    await tx`insert into public.messages (conversation_id, sender_id, kind, body)
             select ${conv.id}, ${user.id}, 'system', ${`${nick?.nickname ?? "A member"} ${target === user.id ? "left" : "was removed from"} the group`}
              where exists (select 1 from public.conversation_members where conversation_id = ${conv.id} and user_id = ${user.id})`;
    // Hand the group over if the owner leaves.
    if (target === user.id && member?.role === "owner") {
      await tx`update public.conversation_members set role = 'owner'
                where conversation_id = ${conv.id} and user_id = (select user_id from public.conversation_members where conversation_id = ${conv.id} order by joined_at limit 1)`;
    }
  });
  return { ok: true };
});
