import { z } from "zod";
import { handler } from "@/server/api";
import { audit } from "@/server/notify";
import { notFound } from "@/server/errors";

/** Problem reports from members (Settings → Help → Report a problem). */
export const GET = handler({ auth: "staff" }, async ({ db, query }) => {
  const status = query.get("status") === "resolved" ? "resolved" : "open";
  const offset = Math.max(0, Number(query.get("offset") ?? 0) || 0);
  const rows = await db((tx) => tx<{
    id: string; category: string; message: string; page: string; user_agent: string; status: string; staff_note: string;
    created_at: Date; resolved_at: Date | null; nickname: string | null; email: string | null; resolver: string | null;
  }[]>`
    select s.id, s.category, s.message, s.page, s.user_agent, s.status, s.staff_note, s.created_at, s.resolved_at,
           pr.nickname, u.email, rp.nickname as resolver
      from public.support_requests s
      left join public.profiles pr on pr.user_id = s.user_id
      left join public.users u on u.id = s.user_id
      left join public.profiles rp on rp.user_id = s.resolved_by
     where s.status = ${status}
     order by s.created_at ${status === "open" ? tx`asc` : tx`desc`}
     limit 51 offset ${offset}`);
  return {
    items: rows.slice(0, 50).map((r) => ({
      id: r.id, category: r.category, message: r.message, page: r.page, userAgent: r.user_agent, status: r.status, staffNote: r.staff_note,
      createdAt: r.created_at.toISOString(), resolvedAt: r.resolved_at?.toISOString() ?? null,
      member: r.nickname ? { nickname: r.nickname, email: r.email } : null, resolver: r.resolver,
    })),
    nextOffset: rows.length > 50 ? offset + 50 : null,
  };
});

const schema = z.object({ id: z.uuid(), status: z.enum(["open", "resolved"]), note: z.string().trim().max(1000).default("") });

export const PATCH = handler({ auth: "staff", body: schema }, async ({ user, db, body }) => {
  await db(async (tx) => {
    const [r] = await tx`
      update public.support_requests
         set status = ${body.status}, staff_note = ${body.note},
             resolved_by = ${body.status === "resolved" ? user.id : null},
             resolved_at = ${body.status === "resolved" ? tx`now()` : null}
       where id = ${body.id} returning 1`;
    if (!r) throw notFound();
    await audit(tx, user.id, `admin.support.${body.status === "resolved" ? "resolve" : "reopen"}`, { type: "support", id: body.id });
  });
  return { ok: true };
});
