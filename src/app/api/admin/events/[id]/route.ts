import { z } from "zod";
import { handler } from "@/server/api";
import { notify, audit } from "@/server/notify";
import { notFound, badRequest } from "@/server/errors";

const schema = z.object({ action: z.enum(["approve_venue", "reject_venue", "remove", "restore"]), reason: z.string().trim().max(500).default("") });

export const PATCH = handler({ auth: "staff", body: schema }, async ({ params, user, db, body }) => {
  await db(async (tx) => {
    const [e] = await tx<{ id: string; title: string; creator_id: string | null; club_id: string | null; address: string | null }[]>`
      select id, title, creator_id, club_id, address from public.events where id = ${params.id}`;
    if (!e) throw notFound();
    // Club venues and in-person community meetups carry an address; online events have none to review.
    if ((body.action === "approve_venue" || body.action === "reject_venue") && !e.address) {
      throw badRequest("This event has no address to review.");
    }
    if (body.action === "approve_venue") await tx`update public.events set venue_status = 'approved' where id = ${e.id}`;
    if (body.action === "reject_venue") await tx`update public.events set venue_status = 'rejected' where id = ${e.id}`;
    if (body.action === "remove") await tx`update public.events set status = 'removed' where id = ${e.id}`;
    if (body.action === "restore") await tx`update public.events set status = 'scheduled' where id = ${e.id} and status = 'removed'`;
    if (e.creator_id) {
      if (body.action === "approve_venue" || body.action === "reject_venue") {
        await notify(tx, { userId: e.creator_id, type: "venue_status", entityType: "event", entityId: e.id, data: { title: e.title, status: body.action === "approve_venue" ? "approved" : "rejected", reason: body.reason } });
      } else if (body.action === "remove") {
        await notify(tx, { userId: e.creator_id, type: "content_removed", entityType: "event", entityId: e.id, data: { kind: "event", title: e.title, reason: body.reason } });
      }
    }
    await audit(tx, user.id, `admin.event.${body.action}`, { type: "event", id: e.id }, { reason: body.reason });
  });
  return { ok: true };
});
