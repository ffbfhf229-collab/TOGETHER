import { z } from "zod";
import { handler } from "@/server/api";

export const POST = handler({ auth: "member", body: z.object({ ids: z.array(z.uuid()).min(1).max(30) }), limit: "view" }, async ({ body, user, db }) => {
  await db((tx) => tx`
    insert into public.post_views (user_id, post_id)
    select ${user.id}, p.id from public.posts p where p.id = any(${body.ids}::uuid[])
    on conflict (user_id, post_id) do update set viewed_at = now()`);
  return { ok: true };
});
