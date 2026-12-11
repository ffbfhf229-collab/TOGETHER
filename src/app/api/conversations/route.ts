import { z } from "zod";
import { handler, requireGuardianConsent } from "@/server/api";
import { listConversations, ensureDirect } from "@/server/chats";
import { checkText } from "@/server/moderation";
import { notify } from "@/server/notify";
import { forbidden } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";

export const GET = handler({ auth: "member" }, async ({ user, db }) => {
  const items = await db((tx) => listConversations(tx, user));
  return { items };
});

const schema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("direct"), userId: z.uuid() }),
  z.object({ type: z.literal("group"), title: z.string().trim().min(1).max(80), memberIds: z.array(z.uuid()).min(1).max(49) }),
]);

export const POST = handler({ auth: "member", body: schema }, async ({ user, db, body }) => {
  requireGuardianConsent(user);
  if (body.type === "direct") {
    const id = await db((tx) => ensureDirect(tx, user, body.userId));
    return { id };
  }
  await rateLimit("groupCreate", user.id);
  await checkText(body.title, { context: "name", field: "title" });
  const members = [...new Set(body.memberIds.filter((id) => id !== user.id))];
  const id = await db(async (tx) => {
    // Group chats can only include friends (mutual consent) of the creator.
    const ok = await tx<{ id: string }[]>`
      select m.id from public.members m
       where m.id = any(${members}::uuid[]) and m.status = 'active' and m.is_minor = ${user.isMinor}
         and exists (select 1 from public.friendships f where f.user_a = least(m.id, ${user.id}::uuid) and f.user_b = greatest(m.id, ${user.id}::uuid))
         and not app.is_blocked_between(m.id, ${user.id})`;
    if (ok.length !== members.length) throw forbidden("You can only add friends to a group chat.");
    const [c] = await tx<{ id: string }[]>`insert into public.conversations (kind, title, created_by) values ('group', ${body.title}, ${user.id}) returning id`;
    await tx`insert into public.conversation_members (conversation_id, user_id, role) values (${c.id}, ${user.id}, 'owner')`;
    for (const m of members) {
      await tx`insert into public.conversation_members (conversation_id, user_id, role) values (${c.id}, ${m}, 'member')`;
      await notify(tx, { userId: m, type: "group_added", actorId: user.id, entityType: "conversation", entityId: c.id, data: { title: body.title } });
    }
    await tx`insert into public.messages (conversation_id, sender_id, kind, body) values (${c.id}, ${user.id}, 'system', ${`${user.nickname} created the group "${body.title}"`})`;
    return c.id;
  });
  return { id };
});
