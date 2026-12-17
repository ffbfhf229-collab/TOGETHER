import { z } from "zod";
import { handler } from "@/server/api";
import { assistantInfo, prepareTurn, streamTurn } from "@/server/assistant";
import { conflict, notFound } from "@/server/errors";

/** Which engine answers, and the member's own conversations (newest first). */
export const GET = handler({ auth: "member" }, async ({ user, db }) => {
  const conversations = await db((tx) => tx<{ id: string; title: string; updated_at: Date }[]>`
    select id, title, updated_at from public.ai_conversations where user_id = ${user.id} order by updated_at desc limit 50`);
  return { assistant: assistantInfo(), conversations: conversations.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updated_at.toISOString() })) };
});

const askSchema = z.object({
  conversationId: z.uuid("Invalid conversation").optional(),
  message: z.string().trim().min(1, "Write a message first.").max(2000, "Keep it under 2000 characters."),
});

/** Asks TOGETHER AI. The answer streams back as NDJSON: start, delta…, cards?, done | error. */
export const POST = handler({ auth: "member", body: askSchema, limit: ["assistant", "assistantDay"] }, async ({ user, db, body }) => {
  const turn = await prepareTurn(db, user, body.conversationId, body.message);
  if ("error" in turn) {
    if (turn.error === "full") throw conflict("This conversation is full. Start a new one.");
    throw notFound("Conversation not found.");
  }
  return streamTurn(db, user, turn, body.message);
});
