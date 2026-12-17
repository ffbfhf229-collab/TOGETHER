import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { notFound } from "@/server/errors";

/** Withdraw your own open appeal. */
export const DELETE = handler({ auth: "user" }, async ({ user, params }) => {
  const rows = await asSystem((tx) => tx<{ id: string }[]>`
    update public.appeals set status = 'withdrawn', handled_at = now()
     where id = ${params.id} and user_id = ${user.id} and status = 'open' returning id`);
  if (!rows.length) throw notFound("Open appeal not found.");
  return { ok: true };
});
