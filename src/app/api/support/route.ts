import { handler } from "@/server/api";
import { supportSchema } from "@/lib/validation";
import { notify } from "@/server/notify";

type Row = { id: string; category: string; message: string; status: "open" | "resolved"; staff_note: string; created_at: Date; resolved_at: Date | null };

const toItem = (r: Row) => ({
  id: r.id,
  category: r.category,
  message: r.message,
  status: r.status,
  staffNote: r.staff_note,
  createdAt: r.created_at.toISOString(),
  resolvedAt: r.resolved_at?.toISOString() ?? null,
});

/** The member's own problem reports and their status. */
export const GET = handler({ auth: "user" }, async ({ user, db }) => {
  const rows = await db((tx) => tx<Row[]>`
    select id, category, message, status, staff_note, created_at, resolved_at
      from public.support_requests where user_id = ${user.id}
     order by created_at desc limit 20`);
  return { items: rows.map(toItem) };
});

/** "Report a problem": stored for the TOGETHER team, who see it in Admin → Support. */
export const POST = handler({ auth: "user", body: supportSchema, limit: "report" }, async ({ user, db, body, req }) => {
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 300);
  const item = await db(async (tx) => {
    const [r] = await tx<Row[]>`
      insert into public.support_requests (user_id, category, message, page, user_agent)
      values (${user.id}, ${body.category}, ${body.message}, ${body.page}, ${ua})
      returning id, category, message, status, staff_note, created_at, resolved_at`;
    const staff = await tx<{ id: string }[]>`select id from public.members where role in ('admin', 'moderator') and status = 'active'`;
    for (const s of staff) {
      await notify(tx, { userId: s.id, type: "support_request", actorId: user.id, entityType: "support", entityId: r.id, data: { category: body.category } });
    }
    return toItem(r);
  });
  return { item };
});
