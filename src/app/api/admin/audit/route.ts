import { handler } from "@/server/api";

export const GET = handler({ auth: "admin" }, async ({ db, query }) => {
  const action = (query.get("action") ?? "").trim().slice(0, 60);
  const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0);
  const rows = await db((tx) => tx<{ id: string; action: string; target_type: string | null; target_id: string | null; details: unknown; created_at: Date; actor: string | null }[]>`
    select a.id::text, a.action, a.target_type, a.target_id, a.details, a.created_at, ap.nickname as actor
      from public.audit_log a left join public.profiles ap on ap.user_id = a.actor_id
     where (${action} = '' or a.action ilike ${action + "%"})
     order by a.created_at desc limit 101 offset ${offset}`);
  return {
    items: rows.slice(0, 100).map((r) => ({ id: r.id, action: r.action, targetType: r.target_type, targetId: r.target_id, details: r.details, createdAt: r.created_at.toISOString(), actor: r.actor ?? "system" })),
    nextOffset: rows.length > 100 ? offset + 100 : null,
  };
});
