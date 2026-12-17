import { handler } from "@/server/api";
import { withSafetyRecords } from "@/server/trust";
import { publish } from "@/server/realtime";
import { notFound, forbidden } from "@/server/errors";
import { isStaff } from "@/server/auth";
import { asSystem } from "@/server/db";
import { editMessage, loadMessage } from "@/server/chats";
import { messageEditSchema } from "@/lib/validation";

/** One message, e.g. to refresh it after a live "edited" event. */
export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  const message = await db((tx) => loadMessage(tx, user, params.id));
  if (!message) throw notFound("Message not found.");
  return { message };
});

/** Edit your own text message (first few minutes only). */
export const PATCH = handler({ auth: "member", body: messageEditSchema, limit: "messageEdit" }, async ({ params, user, db, body }) => {
  const message = await withSafetyRecords(() => db((tx) => editMessage(tx, user, params.id, body.body)));
  return { message };
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db(async (tx) => {
    const [m] = await tx<{ sender_id: string | null; conversation_id: string; kind: string; community_id: string | null; body: string; status: string }[]>`
      select msg.sender_id, msg.conversation_id, c.kind, c.community_id, msg.body, msg.status
        from public.messages msg join public.conversations c on c.id = msg.conversation_id where msg.id = ${params.id}`;
    if (!m) throw notFound();
    let status: "deleted" | "removed" = "deleted";
    if (m.sender_id !== user.id) {
      const [r] = m.community_id ? await tx`select app.community_role(${m.community_id}) as role` : [{ role: null }];
      if (!(r?.role === "owner" || r?.role === "moderator" || isStaff(user))) throw forbidden();
      status = "removed";
    } else if (m.status === "visible" && m.body) {
      // Deleting a message someone already reported keeps its text for the moderators
      // (members can't see reports about themselves, so this check runs as the system).
      const body = m.body;
      await asSystem(async (sys) => {
        const [reported] = await sys<{ n: number }[]>`
          select count(*)::int as n from public.reports where target_type = 'message' and target_id = ${params.id} and status in ('open', 'reviewing')`;
        if (reported?.n) await sys`insert into public.message_edits (message_id, previous_body, reason) values (${params.id}, ${body}, 'delete')`;
      }, user.id);
    }
    await tx`update public.messages set status = ${status}, body = '', media_id = null, shared_post_id = null where id = ${params.id}`;
    await publish(tx, { topic: `conv:${m.conversation_id}`, type: "message_deleted", data: { id: params.id } });
  });
  return { ok: true };
});
