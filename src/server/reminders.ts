import "server-only";
import type { Tx } from "./db";
import { notify } from "./notify";

/**
 * Event reminders for registered participants, run by the maintenance loop
 * (every few minutes, so "an hour before" means 55–65 minutes before):
 *   • "day"  – about 24 hours before, if they registered before that point
 *   • "hour" – about an hour before, if they registered more than an hour ahead
 * Each reminder is sent once per start time: event_participants.*_reminder_for
 * holds the start time it was sent for, so moving the event re-arms it.
 * Only scheduled events and active members; respects the member's
 * "Event reminders" notification setting.
 *
 * Due reminders are claimed in one statement before anything is sent:
 *   • runs that overlap (a manual run during the timer, several app instances)
 *     skip rows another run holds, and see them as sent once it commits;
 *   • the start time is copied inside the database, at full precision (a
 *     JavaScript Date would drop the microseconds and re-arm the reminder).
 * Notifications go out in the same transaction, so a failure un-claims them.
 */
export async function sendEventReminders(tx: Tx): Promise<number> {
  const due = await tx<{ event_id: string; user_id: string; title: string; starts_at: Date; kind: "day" | "hour" }[]>`
    with due as (
      select ep.event_id, ep.user_id, e.starts_at, e.starts_at <= now() + interval '65 minutes' as hour
        from public.event_participants ep
        join public.events e on e.id = ep.event_id
        join public.users u on u.id = ep.user_id
       where ep.status = 'registered'
         and e.status = 'scheduled'
         and u.status = 'active'
         and e.starts_at > now()
         and (
           (e.starts_at <= now() + interval '65 minutes'
              and ep.hour_reminder_for is distinct from e.starts_at
              and ep.updated_at < e.starts_at - interval '60 minutes')
           or
           (e.starts_at <= now() + interval '24 hours'
              and e.starts_at > now() + interval '3 hours'
              and ep.day_reminder_for is distinct from e.starts_at
              and ep.updated_at < e.starts_at - interval '24 hours')
         )
       order by e.starts_at
       limit 500
       for update of ep skip locked
    )
    update public.event_participants ep
       -- An hour-before reminder also settles the day-before one (no late "tomorrow" after it).
       set day_reminder_for = due.starts_at,
           hour_reminder_for = case when due.hour then due.starts_at else ep.hour_reminder_for end
      from due, public.events e
     where ep.event_id = due.event_id and ep.user_id = due.user_id and e.id = due.event_id
    returning ep.event_id, ep.user_id, e.title, due.starts_at, case when due.hour then 'hour' else 'day' end as kind`;
  for (const r of due) {
    await notify(tx, {
      userId: r.user_id,
      type: "event_reminder",
      entityType: "event",
      entityId: r.event_id,
      data: { title: r.title, startsAt: r.starts_at.toISOString(), kind: r.kind },
    });
  }
  return due.length;
}
