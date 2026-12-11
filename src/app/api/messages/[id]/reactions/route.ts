import { handler } from "@/server/api";
import { reactToMessage } from "@/server/chats";
import { reactionSchema } from "@/lib/validation";

/** Set your reaction (one per message; a new one replaces the old). */
export const PUT = handler({ auth: "member", body: reactionSchema, limit: "reaction" }, async ({ params, user, db, body }) => {
  await db((tx) => reactToMessage(tx, user, params.id, body.emoji));
  return { ok: true };
});

/** Remove your reaction. */
export const DELETE = handler({ auth: "member", limit: "reaction" }, async ({ params, user, db }) => {
  await db((tx) => reactToMessage(tx, user, params.id, null));
  return { ok: true };
});
