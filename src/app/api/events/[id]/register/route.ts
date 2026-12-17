import { handler, requireGuardianConsent } from "@/server/api";
import { eventSelect, eventVisible, toEvent, type EventRow } from "@/server/groups";
import { notify } from "@/server/notify";
import { assertVerifiedParticipant } from "@/server/verification";
import { notFound, badRequest, conflict } from "@/server/errors";

export const POST = handler({ auth: "member", limit: "apply" }, async ({ params, user, db }) => {
  requireGuardianConsent(user);
  return db(async (tx) => {
    const [r] = await tx<(EventRow & { creator_id: string | null })[]>`
      select x.*, ev.creator_id from (${eventSelect(tx, user.id)} where e.id = ${params.id} and ${eventVisible(tx, user)}) x
        join public.events ev on ev.id = x.id`;
    if (!r) throw notFound("Event not found.");
    const ev = toEvent(r, user);
    if (ev.viewer.registered) return { event: ev };
    if (!ev.viewer.canRegister) throw badRequest(ev.viewer.reason ?? "You can't register for this event.");
    const [gate] = await tx<{ requires_verification: boolean; age_policy: string; community_id: string | null; location_type: string }[]>`
      select requires_verification, age_policy, community_id, location_type from public.events where id = ${r.id}`;
    // Community meetups in person always need attendees approved for offline activities,
    // including events created before this rule existed.
    const offlineCommunity = !!gate?.community_id && gate.location_type !== "online";
    if (gate?.requires_verification || offlineCommunity) {
      await assertVerifiedParticipant(tx, user, { adultsOnly: gate.age_policy === "adults_only", minorsOnly: gate.age_policy === "minors_only" });
    }
    try {
      await tx.savepoint((sp) => sp`
        insert into public.event_participants (event_id, user_id, status) values (${r.id}, ${user.id}, 'registered')
        on conflict (event_id, user_id) do update set status = 'registered', updated_at = now()`);
    } catch (e) {
      if ((e as Error).message?.includes("event_full")) throw conflict("Sorry, the last spot was just taken.");
      throw e;
    }
    if (r.creator_id) {
      await notify(tx, { userId: r.creator_id, type: "event_registration", actorId: user.id, entityType: "event", entityId: r.id, data: { title: r.title } });
    }
    const [after] = await tx<EventRow[]>`${eventSelect(tx, user.id)} where e.id = ${r.id}`;
    return { event: toEvent(after, user) };
  });
});

export const DELETE = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    await tx`update public.event_participants set status = 'cancelled', updated_at = now() where event_id = ${params.id} and user_id = ${user.id}`;
    const [after] = await tx<EventRow[]>`${eventSelect(tx, user.id)} where e.id = ${params.id}`;
    return { event: after ? toEvent(after, user) : null };
  });
});
