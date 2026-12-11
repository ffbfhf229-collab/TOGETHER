import { z } from "zod";
import { handler } from "@/server/api";
import { notify, audit } from "@/server/notify";
import { notFound } from "@/server/errors";

export const GET = handler({ auth: "staff" }, async ({ db, query }) => {
  const q = (query.get("q") ?? "").trim().slice(0, 80);
  const like = "%" + q.replace(/[%_\\]/g, "\\$&") + "%";
  const rows = await db((tx) => tx<{ id: string; slug: string; name: string; visibility: string; age_policy: string; member_count: number; status: string; status_reason: string | null; created_at: Date; owner: string | null; reports: number }[]>`
    select c.id, c.slug, c.name, c.visibility, c.age_policy, c.member_count, c.status, c.status_reason, c.created_at, op.nickname as owner,
           (select count(*)::int from public.reports r where r.target_type = 'community' and r.target_id = c.id and r.status in ('open','reviewing')) as reports
      from public.communities c left join public.profiles op on op.user_id = c.owner_id
     where (${q} = '' or c.name ilike ${like})
     order by reports desc, c.created_at desc limit 100`);
  return { items: rows.map((r) => ({ ...r, ageP: undefined, agePolicy: r.age_policy, memberCount: r.member_count, statusReason: r.status_reason, createdAt: r.created_at.toISOString() })) };
});

const schema = z.object({ id: z.uuid(), action: z.enum(["suspend", "reinstate"]), reason: z.string().trim().max(500).default("") });

export const PATCH = handler({ auth: "staff", body: schema }, async ({ user, db, body }) => {
  await db(async (tx) => {
    const [c] = await tx<{ owner_id: string | null; name: string; slug: string }[]>`
      update public.communities set status = ${body.action === "suspend" ? "suspended" : "active"}, status_reason = ${body.action === "suspend" ? body.reason : null}
       where id = ${body.id} returning owner_id, name, slug`;
    if (!c) throw notFound();
    if (c.owner_id && body.action === "suspend") {
      await notify(tx, { userId: c.owner_id, type: "content_removed", entityType: "community", entityId: body.id, data: { kind: "community", title: c.name, reason: body.reason } });
    }
    await audit(tx, user.id, `admin.community.${body.action}`, { type: "community", id: body.id }, { reason: body.reason });
  });
  return { ok: true };
});
