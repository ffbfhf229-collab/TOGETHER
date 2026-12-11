import { z } from "zod";
import { handler } from "@/server/api";
import { mediaUrl } from "@/server/storage";
import type { NotificationItem } from "@/lib/types";
import type { Plan } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ user, db, query }) => {
  const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0);
  const rows = await db((tx) => tx<{ id: string; type: string; actor_id: string | null; nickname: string | null; avatar_id: string | null; plan: Plan | null; entity_type: string | null; entity_id: string | null; data: Record<string, unknown>; read_at: Date | null; created_at: Date }[]>`
    select n.id, n.type, n.actor_id, pr.nickname, pr.avatar_id, m.plan, n.entity_type, n.entity_id, n.data, n.read_at, n.created_at
      from public.notifications n
      left join public.profiles pr on pr.user_id = n.actor_id
      left join public.members m on m.id = n.actor_id
     where n.user_id = ${user.id}
     order by n.created_at desc limit 31 offset ${offset}`);
  const items: NotificationItem[] = rows.slice(0, 30).map((r) => ({
    id: r.id,
    type: r.type,
    actor: r.actor_id && r.nickname ? { id: r.actor_id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan ?? "free" } : null,
    entityType: r.entity_type,
    entityId: r.entity_id,
    data: r.data,
    readAt: r.read_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
  }));
  return { items, nextOffset: rows.length > 30 ? offset + 30 : null };
});

export const POST = handler({ auth: "member", body: z.object({ ids: z.array(z.uuid()).max(100).optional(), all: z.boolean().optional() }) }, async ({ user, db, body }) => {
  await db((tx) =>
    body.all
      ? tx`update public.notifications set read_at = now() where user_id = ${user.id} and read_at is null`
      : tx`update public.notifications set read_at = now() where user_id = ${user.id} and id = any(${body.ids ?? []}::uuid[]) and read_at is null`,
  );
  return { ok: true };
});
