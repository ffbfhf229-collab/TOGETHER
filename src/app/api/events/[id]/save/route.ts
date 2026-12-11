import { handler } from "@/server/api";
import { notFound } from "@/server/errors";

export const POST = handler({ auth: "member", limit: "like" }, async ({ params, user, db }) => {
  await db(async (tx) => {
    const [e] = await tx`select 1 from public.events where id = ${params.id} and status <> 'removed'`;
    if (!e) throw notFound();
    await tx`insert into public.saved_events (user_id, event_id) values (${user.id}, ${params.id}) on conflict do nothing`;
  });
  return { saved: true };
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db((tx) => tx`delete from public.saved_events where user_id = ${user.id} and event_id = ${params.id}`);
  return { saved: false };
});
