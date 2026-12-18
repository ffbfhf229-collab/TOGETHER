import { z } from "zod";
import { handler } from "@/server/api";
import { pairInfo } from "@/server/safety";
import { notify } from "@/server/notify";
import { notFound, forbidden, badRequest } from "@/server/errors";
import { makeFriends } from "@/server/friends";

export const PATCH = handler({ auth: "member", body: z.object({ action: z.enum(["accept", "decline", "cancel"]) }) }, async ({ params, user, db, body }) => {
  return db(async (tx) => {
    const [r] = await tx<{ id: string; from_user: string; to_user: string; status: string }[]>`
      select id, from_user, to_user, status from public.friend_requests where id = ${params.id} for update`; // accept, decline and cancel at the same moment: one wins, the others see it handled
    if (!r) throw notFound();
    if (r.status !== "pending") throw badRequest("This request was already handled.");
    if (body.action === "cancel") {
      if (r.from_user !== user.id) throw forbidden();
      await tx`update public.friend_requests set status = 'cancelled', responded_at = now() where id = ${r.id}`;
      return { status: "cancelled" };
    }
    if (r.to_user !== user.id) throw forbidden();
    if (body.action === "decline") {
      await tx`update public.friend_requests set status = 'declined', responded_at = now() where id = ${r.id}`;
      return { status: "declined" };
    }
    const pair = await pairInfo(tx, user, r.from_user);
    if (!pair || pair.blockedMe || pair.blockedByMe || !pair.sameAgeGroup) throw forbidden("This request can no longer be accepted.");
    await tx`update public.friend_requests set status = 'accepted', responded_at = now() where id = ${r.id}`;
    await makeFriends(tx, user.id, r.from_user);
    await notify(tx, { userId: r.from_user, type: "friend_accepted", actorId: user.id, entityType: "user", entityId: user.id });
    return { status: "friends" };
  });
});
