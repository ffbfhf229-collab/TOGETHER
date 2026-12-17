import { handler } from "@/server/api";

/** Appeals queue for moderators (oldest open first). API only: the admin dashboard is a separate project. */
export const GET = handler({ auth: "staff" }, async ({ db, query }) => {
  const status = query.get("status") ?? "open";
  if (!["open", "upheld", "overturned", "withdrawn"].includes(status)) return { items: [] };
  const rows = await db((tx) => tx<{ id: string; user_id: string; nickname: string | null; target_type: string; target_id: string | null; message: string; quoted_text: string | null; status: string; resolution: string | null; created_at: Date; handled_at: Date | null; decision: string | null }[]>`
    select a.id, a.user_id, p.nickname, a.target_type, a.target_id, a.message, a.quoted_text, a.status, a.resolution, a.created_at, a.handled_at,
           coalesce(sa.explanation, cf.explanation) as decision
      from public.appeals a
      left join public.profiles p on p.user_id = a.user_id
      left join public.safety_actions sa on a.target_type = 'safety_action' and sa.id = a.target_id
      left join public.contact_filter_events cf on a.target_type = 'contact_filter' and cf.id = a.target_id
     where a.status = ${status}
     order by ${status === "open" ? tx`a.created_at asc` : tx`a.created_at desc`}
     limit 50`);
  return {
    items: rows.map((r) => ({
      id: r.id, user: { id: r.user_id, nickname: r.nickname }, targetType: r.target_type, targetId: r.target_id, message: r.message,
      quotedText: r.quoted_text, decision: r.decision, status: r.status, resolution: r.resolution,
      createdAt: r.created_at.toISOString(), handledAt: r.handled_at?.toISOString() ?? null,
    })),
  };
});
