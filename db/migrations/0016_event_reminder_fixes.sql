-- 0016 · Event reminders: remember which start time each reminder was for
--
-- Instead of "sent at", each column now holds the event start time the
-- reminder was sent for. When organisers move the event, the stored value no
-- longer matches and the reminder goes out again for the new time; no reset
-- (and no write to other members' rows) is needed.
--
-- The write policy on event_participants also lets system jobs (the reminder
-- job) update rows; members can still only change their own registration.

alter table public.event_participants rename column reminded_day_at to day_reminder_for;
alter table public.event_participants rename column reminded_hour_at to hour_reminder_for;
-- No reminder has been sent by the earlier version yet (it never ran successfully).
update public.event_participants set day_reminder_for = null, hour_reminder_for = null
 where day_reminder_for is not null or hour_reminder_for is not null;

drop policy event_participants_write on public.event_participants;
create policy event_participants_write on public.event_participants for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid() or app.is_system());
