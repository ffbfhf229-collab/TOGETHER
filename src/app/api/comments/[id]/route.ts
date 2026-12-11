import { handler } from "@/server/api";
import { notFound, forbidden } from "@/server/errors";
import { isStaff } from "@/server/auth";

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db(async (tx) => {
    const [c] = await tx`
      select c.author_id, p.author_id as post_author from public.comments c join public.posts p on p.id = c.post_id where c.id = ${params.id}`;
    if (!c) throw notFound();
    if (c.author_id !== user.id && c.post_author !== user.id && !isStaff(user)) throw forbidden();
    await tx`update public.comments set status = 'removed' where id = ${params.id}`;
  });
  return { ok: true };
});
