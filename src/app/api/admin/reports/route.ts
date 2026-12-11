import { handler } from "@/server/api";
import { targetPreview } from "@/server/admin";

export const GET = handler({ auth: "staff" }, async ({ db, query }) => {
  const status = query.get("status") ?? "queue";
  const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0);
  return db(async (tx) => {
    const rows = await tx<{
      id: string; target_type: string; target_id: string; target_user_id: string | null; reason: string; details: string; priority: number;
      status: string; resolution: string | null; created_at: Date; handled_at: Date | null; reporter: string | null; target_nickname: string | null;
      handler: string | null; same_target: number; target_is_minor: boolean | null;
    }[]>`
      select r.id, r.target_type, r.target_id, r.target_user_id, r.reason, r.details, r.priority, r.status, r.resolution, r.created_at, r.handled_at,
             rp.nickname as reporter, tp.nickname as target_nickname, hp.nickname as handler, tm.is_minor as target_is_minor,
             (select count(*)::int from public.reports x where x.target_type = r.target_type and x.target_id = r.target_id) as same_target
        from public.reports r
        left join public.profiles rp on rp.user_id = r.reporter_id
        left join public.profiles tp on tp.user_id = r.target_user_id
        left join public.members tm on tm.id = r.target_user_id
        left join public.profiles hp on hp.user_id = r.handled_by
       where ${status === "queue" ? tx`r.status in ('open', 'reviewing')` : tx`r.status = ${status}`}
       order by ${status === "queue" ? tx`r.priority asc, r.created_at asc` : tx`r.created_at desc`}
       limit 31 offset ${offset}`;
    const items = [];
    for (const r of rows.slice(0, 30)) {
      items.push({
        id: r.id, targetType: r.target_type, targetId: r.target_id, reason: r.reason, details: r.details, priority: r.priority, status: r.status,
        resolution: r.resolution, createdAt: r.created_at.toISOString(), handledAt: r.handled_at?.toISOString() ?? null,
        reporter: r.reporter ?? "TOGETHER safety filter", handler: r.handler, reportsOnTarget: r.same_target,
        targetUser: r.target_user_id ? { id: r.target_user_id, nickname: r.target_nickname, isMinor: r.target_is_minor } : null,
        preview: await targetPreview(tx, r.target_type, r.target_id),
      });
    }
    return { items, nextOffset: rows.length > 30 ? offset + 30 : null };
  });
});
