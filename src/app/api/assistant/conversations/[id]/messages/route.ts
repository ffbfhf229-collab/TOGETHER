import { handler } from "@/server/api";
import { notFound } from "@/server/errors";

/** Clears a conversation's messages but keeps the conversation. */
export const DELETE = handler({ auth: "member" }, async ({ user, db, params }) => {
  return db(async (tx) => {
    const [c] = await tx<{ id: string }[]>`select id from public.ai_conversations where id = ${params.id} and user_id = ${user.id}`;
    if (!c) throw notFound("Conversation not found.");
    await tx`delete from public.ai_messages where conversation_id = ${c.id}`;
    await tx`update public.ai_conversations set updated_at = now() where id = ${c.id}`;
    return { ok: true };
  });
});
