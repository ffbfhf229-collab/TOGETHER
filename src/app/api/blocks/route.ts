import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";

export const GET = handler({ auth: "member" }, async ({ user, db }) => {
  const rows = await db((tx) => tx<{ id: string; nickname: string; avatar_id: string | null; created_at: Date }[]>`
    select b.blocked_id as id, pr.nickname, pr.avatar_id, b.created_at
      from public.blocks b join public.profiles pr on pr.user_id = b.blocked_id
     where b.blocker_id = ${user.id} order by b.created_at desc`);
  return { items: rows.map((r) => ({ id: r.id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), blockedAt: r.created_at })) };
});
