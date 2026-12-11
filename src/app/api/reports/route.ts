import { handler } from "@/server/api";
import { reportSchema } from "@/lib/validation";
import { notFound } from "@/server/errors";

const HIGH = new Set(["child_safety", "adult_contacting_minor", "self_harm", "violence", "underage"]);

export const POST = handler({ auth: "member", body: reportSchema, limit: "report" }, async ({ body, user, db }) => {
  await db(async (tx) => {
    // Resolve the member behind the reported content (for the moderation queue).
    const owner = await (async () => {
      switch (body.targetType) {
        case "user": return (await tx`select id from public.members where id = ${body.targetId}`)[0]?.id;
        case "post": return (await tx`select author_id as id from public.posts where id = ${body.targetId}`)[0]?.id;
        case "comment": return (await tx`select author_id as id from public.comments where id = ${body.targetId}`)[0]?.id;
        case "message": return (await tx`select sender_id as id from public.messages where id = ${body.targetId}`)[0]?.id;
        case "club": return (await tx`select owner_id as id from public.clubs where id = ${body.targetId}`)[0]?.id;
        case "community": return (await tx`select owner_id as id from public.communities where id = ${body.targetId}`)[0]?.id;
        case "event": return (await tx`select creator_id as id from public.events where id = ${body.targetId}`)[0]?.id;
      }
    })();
    if (owner === undefined) throw notFound("We couldn't find what you're reporting.");
    const [dup] = await tx`
      select 1 from public.reports where reporter_id = ${user.id} and target_type = ${body.targetType} and target_id = ${body.targetId} and status in ('open','reviewing')`;
    if (dup) return;
    await tx`
      insert into public.reports (reporter_id, target_type, target_id, target_user_id, reason, details, priority)
      values (${user.id}, ${body.targetType}, ${body.targetId}, ${owner ?? null}, ${body.reason}, ${body.details}, ${HIGH.has(body.reason) ? 0 : 2})`;
  });
  return { ok: true };
});
