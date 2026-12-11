import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { forbidden } from "@/server/errors";
import { endMatchesBetween } from "@/server/planet";

/** Blocking removes friendship, follows and pending requests in both directions. */
export const POST = handler({ auth: "member" }, async ({ params, user, db }) => {
  if (params.id === user.id) throw forbidden("You can't block yourself.");
  await db(async (tx) => {
    await tx`insert into public.blocks (blocker_id, blocked_id) values (${user.id}, ${params.id}) on conflict do nothing`;
    await tx`delete from public.friendships where user_a = least(${user.id}::uuid, ${params.id}::uuid) and user_b = greatest(${user.id}::uuid, ${params.id}::uuid)`;
    await tx`delete from public.follows where follower_id = ${user.id} and followee_id = ${params.id}`;
    await tx`update public.friend_requests set status = 'cancelled', responded_at = now()
              where status = 'pending' and ((from_user = ${user.id} and to_user = ${params.id}) or (from_user = ${params.id} and to_user = ${user.id}))`;
  });
  // Their follow of me belongs to them: remove it as the system.
  await asSystem(async (tx) => {
    await tx`delete from public.follows where follower_id = ${params.id} and followee_id = ${user.id}`;
    await endMatchesBetween(tx, user.id, params.id);
  }, user.id);
  return { ok: true, blocked: true };
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db((tx) => tx`delete from public.blocks where blocker_id = ${user.id} and blocked_id = ${params.id}`);
  return { ok: true, blocked: false };
});
