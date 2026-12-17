import { z } from "zod";
import { handler } from "@/server/api";
import { audit } from "@/server/notify";
import { notFound } from "@/server/errors";

const decisionSchema = z.object({
  decision: z.enum(["upheld", "overturned"]),
  resolution: z.string().trim().min(3, "Explain the decision to the member.").max(1000),
});

/**
 * A moderator decides an appeal. Overturning undoes the decision: the safety
 * action is marked overturned (and stops counting), a contact-filter decision
 * is recorded as a false positive, a suspension is lifted, removed content is
 * restored. Every decision is written to the audit log.
 */
export const PATCH = handler({ auth: "staff", body: decisionSchema, limit: "manage" }, async ({ user, db, params, body }) => {
  return db(async (tx) => {
    const [a] = await tx<{ id: string; user_id: string; target_type: string; target_id: string | null }[]>`
      update public.appeals set status = ${body.decision}, resolution = ${body.resolution}, reviewer_id = ${user.id}, handled_at = now()
       where id = ${params.id} and status = 'open'
       returning id, user_id, target_type, target_id`;
    if (!a) throw notFound("Open appeal not found.");
    if (a.target_type === "contact_filter") {
      await tx`update public.contact_filter_events set outcome = ${body.decision === "overturned" ? "false_positive" : "confirmed"} where id = ${a.target_id}`;
    }
    if (body.decision === "overturned") {
      if (a.target_type === "safety_action") {
        await tx`update public.safety_actions set status = 'overturned' where id = ${a.target_id} and user_id = ${a.user_id}`;
      } else if (a.target_type === "account") {
        await tx`update public.users set status = 'active', suspended_until = null, status_reason = null where id = ${a.user_id} and status = 'suspended'`;
      } else if (a.target_type === "content") {
        await tx`update public.posts set status = 'active' where id = ${a.target_id} and author_id = ${a.user_id} and status = 'removed'`;
        await tx`update public.comments set status = 'visible' where id = ${a.target_id} and author_id = ${a.user_id} and status = 'removed'`;
      }
    }
    await audit(tx, user.id, `appeal.${body.decision}`, { type: "appeal", id: a.id }, { targetType: a.target_type, targetId: a.target_id });
    return { appeal: { id: a.id, status: body.decision } };
  });
});
