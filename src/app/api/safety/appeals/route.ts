import { z } from "zod";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { audit } from "@/server/notify";
import { badRequest, conflict, notFound } from "@/server/errors";

const appealSchema = z.object({
  targetType: z.enum(["safety_action", "contact_filter", "account", "content"]),
  targetId: z.uuid("Invalid id").optional(),
  message: z.string().trim().min(10, "Tell us in a few words why the decision was wrong (at least 10 characters).").max(1500),
  quotedText: z.string().max(2000).optional(),
});

/** Ask a human to review a decision about your account or content. Suspended members can appeal too. */
export const POST = handler({ auth: "user", body: appealSchema, limit: "appeal" }, async ({ user, db, body }) => {
  if (body.targetType !== "account" && !body.targetId) throw badRequest("Choose the decision you want reviewed.");
  const targetId = body.targetType === "account" ? null : body.targetId!;
  await db(async (tx) => {
    if (body.targetType === "safety_action") {
      const [a] = await tx<{ id: string }[]>`select id from public.safety_actions where id = ${targetId} and user_id = ${user.id}`;
      if (!a) throw notFound("Decision not found.");
    } else if (body.targetType === "contact_filter") {
      const [d] = await tx<{ id: string }[]>`select id from public.contact_filter_events where id = ${targetId} and user_id = ${user.id}`;
      if (!d) throw notFound("Decision not found.");
    } else if (body.targetType === "account") {
      if (user.status !== "suspended") throw badRequest("Your account isn't suspended.");
    } else {
      const [c] = await tx<{ id: string }[]>`
        select id from public.posts where id = ${targetId} and author_id = ${user.id} and status = 'removed'
        union all
        select id from public.comments where id = ${targetId} and author_id = ${user.id} and status = 'removed'`;
      if (!c) throw notFound("Removed content not found.");
    }
  });
  try {
    const id = await asSystem(async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        insert into public.appeals (user_id, target_type, target_id, message, quoted_text)
        values (${user.id}, ${body.targetType}, ${targetId}, ${body.message}, ${body.quotedText?.trim() || null})
        returning id`;
      if (body.targetType === "contact_filter") {
        await tx`update public.contact_filter_events set disputed_at = now() where id = ${targetId} and user_id = ${user.id}`;
      }
      await audit(tx, user.id, "appeal.create", { type: body.targetType, id: targetId ?? user.id });
      return row.id;
    });
    return { appeal: { id, status: "open" } };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw conflict("You already asked for a review of this decision.");
    throw e;
  }
});
