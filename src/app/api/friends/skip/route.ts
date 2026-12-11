import { z } from "zod";
import { handler } from "@/server/api";

/** "Skip": this person won't be suggested again for 30 days. */
export const POST = handler({ auth: "member", body: z.object({ targetId: z.uuid() }), limit: "friendSearch" }, async ({ body, user, db }) => {
  await db((tx) => tx`
    insert into public.friend_search_actions (user_id, target_id, action) values (${user.id}, ${body.targetId}, 'skip')
    on conflict (user_id, target_id) do update set action = 'skip', created_at = now()`);
  return { ok: true };
});
