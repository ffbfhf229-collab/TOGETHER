import { z } from "zod";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { removeTarget } from "@/server/admin";
import { notify, audit } from "@/server/notify";
import { notFound, forbidden } from "@/server/errors";

const schema = z.object({
  action: z.enum(["review", "dismiss", "resolve", "remove_content", "suspend_user", "ban_user"]),
  note: z.string().trim().max(500).default(""),
  days: z.number().int().min(1).max(365).default(7),
});

export const PATCH = handler({ auth: "staff", body: schema }, async ({ params, user, db, body }) => {
  const banned = await db(async (tx) => {
    const [r] = await tx<{ id: string; target_type: string; target_id: string; target_user_id: string | null; reporter_id: string | null; reason: string }[]>`
      select id, target_type, target_id, target_user_id, reporter_id, reason from public.reports where id = ${params.id}`;
    if (!r) throw notFound();
    const reason = body.note || `Violation: ${r.reason.replace(/_/g, " ")}`;
    let status = "resolved";
    let banTarget: string | null = null;
    if (body.action === "review") status = "reviewing";
    if (body.action === "dismiss") status = "dismissed";
    if (body.action === "remove_content") {
      const affected = await removeTarget(tx, r.target_type, r.target_id, reason);
      if (affected) await notify(tx, { userId: affected, type: "content_removed", entityType: r.target_type, entityId: r.target_id, data: { kind: r.target_type, reason } });
    }
    if (body.action === "suspend_user" || body.action === "ban_user") {
      if (!r.target_user_id) throw notFound("No member is linked to this report.");
      const [t] = await tx<{ role: string }[]>`select role from public.users where id = ${r.target_user_id}`;
      if (t?.role === "admin" || (t?.role === "moderator" && user.role !== "admin")) throw forbidden("Staff accounts are handled by an administrator.");
      if (body.action === "suspend_user") {
        await tx`update public.users set status = 'suspended', suspended_until = now() + make_interval(days => ${body.days}), status_reason = ${reason} where id = ${r.target_user_id}`;
        await notify(tx, { userId: r.target_user_id, type: "account_status", data: { status: "suspended", days: body.days, reason } });
      } else {
        await tx`update public.users set status = 'banned', status_reason = ${reason} where id = ${r.target_user_id}`;
        banTarget = r.target_user_id;
      }
      if (r.target_type !== "user") await removeTarget(tx, r.target_type, r.target_id, reason);
    }
    // Close every open report about the same thing in one go.
    const closeAll = status !== "reviewing";
    await tx`
      update public.reports set status = ${status}, resolution = ${body.note || body.action}, handled_by = ${user.id}, handled_at = now()
       where ${closeAll ? tx`target_type = ${r.target_type} and target_id = ${r.target_id} and status in ('open', 'reviewing')` : tx`id = ${r.id}`}`;
    if (closeAll && r.reporter_id) {
      await notify(tx, { userId: r.reporter_id, type: "report_update", entityType: "report", entityId: r.id, data: { outcome: status === "dismissed" ? "no_action" : "action_taken" } });
    }
    await audit(tx, user.id, `admin.report.${body.action}`, { type: "report", id: r.id }, { target: r.target_type, targetId: r.target_id, note: body.note });
    return banTarget;
  });
  if (banned) await asSystem((tx) => tx`delete from public.sessions where user_id = ${banned}`);
  return { ok: true };
});
