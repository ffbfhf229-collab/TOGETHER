import { handler } from "@/server/api";

/** "Not interested": hides the post and lowers its category in your recommendations. */
export const POST = handler({ auth: "member", limit: "like" }, async ({ params, user, db }) => {
  await db((tx) => tx`insert into public.hidden_posts (user_id, post_id) values (${user.id}, ${params.id}) on conflict do nothing`);
  return { hidden: true };
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db((tx) => tx`delete from public.hidden_posts where user_id = ${user.id} and post_id = ${params.id}`);
  return { hidden: false };
});
