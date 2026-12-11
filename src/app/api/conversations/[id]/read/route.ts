import { handler } from "@/server/api";
import { conversationAccess } from "@/server/chats";
import { publish } from "@/server/realtime";

export const POST = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db(async (tx) => {
    const { conv } = await conversationAccess(tx, user, params.id);
    const [r] = await tx<{ at: Date }[]>`
      insert into public.conversation_members (conversation_id, user_id, last_read_at) values (${params.id}, ${user.id}, now())
      on conflict (conversation_id, user_id) do update set last_read_at = now()
      returning last_read_at as at`;
    // Read receipts for one-to-one chats.
    if (conv.kind === "direct" || conv.kind === "intro") {
      await publish(tx, { topic: `conv:${conv.id}`, type: "read", data: { userId: user.id, at: r.at.toISOString() } });
    }
  });
  return { ok: true };
});
