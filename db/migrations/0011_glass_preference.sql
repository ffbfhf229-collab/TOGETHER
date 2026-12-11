-- 0011 · Transparency preference
--
-- Members can choose how much "liquid glass" transparency the interface uses:
--   system  – follow the device (reduced transparency / high contrast settings)
--   full    – always translucent, even if the device asks for less
--   reduced – solid surfaces everywhere (easier to read)
-- Saved with the other appearance choices so every device follows.
-- Additive only: no existing data changes.

alter table public.user_preferences add column glass text not null default 'system';
alter table public.user_preferences add constraint user_preferences_glass check (glass in ('system','full','reduced'));
