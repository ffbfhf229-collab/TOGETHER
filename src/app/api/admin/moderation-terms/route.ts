import { z } from "zod";
import { handler } from "@/server/api";
import { audit } from "@/server/notify";
import { invalidateTermCache } from "@/server/moderation";

export const GET = handler({ auth: "staff" }, async ({ db }) => {
  const rows = await db((tx) => tx`select id, term, action, category, created_at as "createdAt" from public.moderation_terms order by category, term`);
  return { items: rows };
});

export const POST = handler({ auth: "admin", body: z.object({
  term: z.string().trim().min(2).max(80),
  action: z.enum(["block", "flag"]),
  category: z.enum(["child_safety", "off_platform", "scam", "hate", "violence", "spam", "other"]),
}) }, async ({ user, db, body }) => {
  await db(async (tx) => {
    await tx`insert into public.moderation_terms (term, action, category) values (${body.term}, ${body.action}, ${body.category})`;
    await audit(tx, user.id, "admin.term.create", { type: "moderation_term", id: body.term }, body);
  });
  invalidateTermCache();
  return { ok: true };
});

export const DELETE = handler({ auth: "admin", body: z.object({ id: z.uuid() }) }, async ({ user, db, body }) => {
  await db(async (tx) => {
    await tx`delete from public.moderation_terms where id = ${body.id}`;
    await audit(tx, user.id, "admin.term.delete", { type: "moderation_term", id: body.id });
  });
  invalidateTermCache();
  return { ok: true };
});
