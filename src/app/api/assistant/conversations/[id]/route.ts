import { handler } from "@/server/api";
import { notFound } from "@/server/errors";
import type { AssistantCard } from "@/lib/assistant-core";

/** One of your own conversations with its messages. Other members' conversations don't exist for you. */
export const GET = handler({ auth: "member" }, async ({ user, db, params }) => {
  return db(async (tx) => {
    const [c] = await tx<{ id: string; title: string }[]>`select id, title from public.ai_conversations where id = ${params.id} and user_id = ${user.id}`;
    if (!c) throw notFound("Conversation not found.");
    const rows = await tx<{ id: string; role: "user" | "assistant"; body: string; cards: AssistantCard[]; created_at: Date }[]>`
      select id, role, body, cards, created_at from public.ai_messages where conversation_id = ${c.id} order by created_at, id limit 200`;
    return { conversation: c, messages: rows.map((m) => ({ id: m.id, role: m.role, body: m.body, cards: m.cards ?? [], createdAt: m.created_at.toISOString() })) };
  });
});

/** Deletes one of your conversations for good. */
export const DELETE = handler({ auth: "member" }, async ({ user, db, params }) => {
  const gone = await db((tx) => tx`delete from public.ai_conversations where id = ${params.id} and user_id = ${user.id} returning id`);
  if (!gone.length) throw notFound("Conversation not found.");
  return { ok: true };
});
