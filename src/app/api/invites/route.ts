import { z } from "zod";
import { handler, requireGuardianConsent } from "@/server/api";
import { asSystem } from "@/server/db";
import { notify } from "@/server/notify";
import { inviteCandidates, sendInvites } from "@/server/invites";
import { badRequest } from "@/server/errors";

const target = z.object({ type: z.enum(["community", "club", "event"]), id: z.uuid() });

/** Friends the member can invite to a community, club or event, with where each one stands. */
export const GET = handler({ auth: "member" }, async ({ user, db, query }) => {
  const t = target.safeParse({ type: query.get("type"), id: query.get("id") });
  if (!t.success) throw badRequest("Choose a community, club or event.");
  return db((tx) => inviteCandidates(tx, user, t.data.type, t.data.id));
});

/** Invite friends (up to 30 at a time). */
export const POST = handler(
  { auth: "member", limit: "invite", body: target.extend({ userIds: z.array(z.uuid()).min(1).max(30) }) },
  async ({ user, db, body }) => {
    requireGuardianConsent(user);
    const r = await db((tx) => sendInvites(tx, user, body.type, body.id, body.userIds));
    if (r.approveClub.length) {
      // Row security lets only club owners change memberships; managers approve too.
      await asSystem(async (s) => {
        for (const id of r.approveClub) {
          const [done] = await s`
            update public.club_members set status = 'active', role = 'member', joined_at = now(), message = ''
             where club_id = ${r.target.id} and user_id = ${id} and status = 'pending' returning 1`;
          if (done) await notify(s, { userId: id, type: "club_approved", actorId: user.id, entityType: "club", entityId: r.target.id, data: { name: r.target.name, slug: r.target.slug } });
        }
      }, user.id);
    }
    return { sent: r.sent };
  },
);
