import { handler } from "@/server/api";
import { withSafetyRecords } from "@/server/trust";
import { messageSchema } from "@/lib/validation";
import { conversationAccess, loadMessages, sendMessage } from "@/server/chats";
import { rateLimit } from "@/server/rate-limit";

export const GET = handler({ auth: "member" }, async ({ params, user, db, query }) => {
  const beforeRaw = query.get("before");
  const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? new Date(beforeRaw) : null;
  return db(async (tx) => {
    await conversationAccess(tx, user, params.id);
    const items = await loadMessages(tx, user, params.id, before, 41);
    return { items: items.length > 40 ? items.slice(1) : items, hasMore: items.length > 40 };
  });
});

export const POST = handler({ auth: "member", body: messageSchema, limit: ["message", "messageHour"] }, async ({ params, user, db, body }) => {
  await rateLimit("general", user.id);
  const { safetyNotice, ...message } = await withSafetyRecords(() => db((tx) => sendMessage(tx, user, params.id, body)));
  return { message, safetyNotice };
});
