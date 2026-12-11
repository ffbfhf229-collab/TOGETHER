import { z } from "zod";
import { handler } from "@/server/api";
import { notify, audit } from "@/server/notify";
import { notFound } from "@/server/errors";

const schema = z.object({ action: z.enum(["remove", "restore"]), reason: z.string().trim().max(300).default("") });

export const PATCH = handler({ auth: "staff", body: schema }, async ({ params, user, db, body }) => {
  await db(async (tx) => {
    const [p] = await tx<{ author_id: string; title: string | null }[]>`
      update public.posts set status = ${body.action === "remove" ? "removed" : "active"},
             status_reason = ${body.action === "remove" ? body.reason || "Removed by moderation" : null}
       where id = ${params.id} returning author_id, title`;
    if (!p) throw notFound();
    if (body.action === "remove") {
      await notify(tx, { userId: p.author_id, type: "content_removed", entityType: "post", entityId: params.id, data: { kind: "post", reason: body.reason, title: p.title } });
    }
    await audit(tx, user.id, `admin.post.${body.action}`, { type: "post", id: params.id }, { reason: body.reason });
  });
  return { ok: true };
});
