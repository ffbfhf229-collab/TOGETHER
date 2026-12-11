import { handler } from "@/server/api";

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db((tx) => tx`delete from public.friendships where user_a = least(${user.id}::uuid, ${params.id}::uuid) and user_b = greatest(${user.id}::uuid, ${params.id}::uuid)`);
  return { ok: true };
});
