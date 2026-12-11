-- 0015 · Event reminders
--
-- Registered participants get an in-app reminder about a day before and about
-- an hour before an event (Settings → Notifications → Event reminders).
-- These columns record which reminders were sent, so each goes out once; they
-- are cleared when the organisers move the start time.

alter table public.event_participants
  add column reminded_day_at timestamptz,
  add column reminded_hour_at timestamptz;

-- (events_upcoming_idx from 0001 already covers the scan over upcoming events.)
