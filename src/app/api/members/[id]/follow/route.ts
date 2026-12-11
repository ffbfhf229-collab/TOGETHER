import { handler } from "@/server/api";
import { pairInfo } from "@/server/safety";
import { notify } from "@/server/notify";
import { forbidden, notFound } from "@/server/errors";

export const POST = handler({ auth: "member", limit: "follow" }, async ({ params, user, db }) => {
  if (params.id === user.id) throw forbidden("You can't follow yourself.");
  await db(async (tx) => {
    const pair = await pairInfo(tx, user, params.id);
    if (!pair || pair.blockedMe || pair.targetStatus !== "active") throw notFound("Member not found.");
    if (pair.blockedByMe) throw forbidden("Unblock this member first.");
    if (!pair.sameAgeGroup) throw forbidden("For safety, adults and members under 18 can't follow each other.");
    const inserted = await tx`insert into public.follows (follower_id, followee_id) values (${user.id}, ${params.id}) on conflict do nothing returning 1`;
    if (inserted.length) await notify(tx, { userId: params.id, type: "follow", actorId: user.id, entityType: "user", entityId: user.id });
  });
  return { ok: true, following: true };
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  await db((tx) => tx`delete from public.follows where follower_id = ${user.id} and followee_id = ${params.id}`);
  return { ok: true, following: false };
});
