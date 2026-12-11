import { handler } from "@/server/api";
import { sendTyping } from "@/server/chats";

/** "… is typing" for the others in the chat. Clients send it at most every few seconds while typing. */
export const POST = handler({ auth: "member", limit: "typing" }, async ({ params, user, db }) => {
  const sent = await db((tx) => sendTyping(tx, user, params.id));
  return { ok: true, sent };
});
