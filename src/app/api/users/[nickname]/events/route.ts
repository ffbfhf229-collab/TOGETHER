import { handler } from "@/server/api";
import { getProfile } from "@/server/profiles";
import { eventSelect, eventVisible, toEvent, type EventRow } from "@/server/groups";
import { notFound } from "@/server/errors";

/**
 * Upcoming events the member registered for, if their privacy settings let
 * you see them, and only events you could see yourself (age rules apply).
 */
export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const profile = await getProfile(tx, user, params.nickname);
    if (!profile) throw notFound();
    if (!profile.sections.events) return { items: [], hidden: true };
    const rows = await tx<EventRow[]>`
      ${eventSelect(tx, user.id)}
      join public.event_participants tp on tp.event_id = e.id and tp.user_id = ${profile.id} and tp.status = 'registered'
       where ${eventVisible(tx, user)} and e.status = 'scheduled' and e.starts_at > now()
       order by e.starts_at
       limit 20`;
    return { items: rows.map((r) => toEvent(r, user)), hidden: false };
  });
});
