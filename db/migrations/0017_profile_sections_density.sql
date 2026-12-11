-- 0017 · Profile clubs & events visibility, interface density
--
-- user_privacy_settings: who may see the clubs you belong to and the events
-- you're going to on your profile. Defaults to friends only: where someone
-- will be, and when, is personal. (Never shown across the teen/adult line,
-- whatever the setting; enforced in the API.)
-- user_preferences.density: comfortable (default) or compact spacing.

alter table public.user_privacy_settings
  add column clubs_visibility text not null default 'friends',
  add column events_visibility text not null default 'friends';
alter table public.user_privacy_settings
  add constraint privacy_clubs_check check (clubs_visibility in ('everyone', 'friends', 'only_me')),
  add constraint privacy_events_check check (events_visibility in ('everyone', 'friends', 'only_me'));

alter table public.user_preferences add column density text not null default 'comfortable';
alter table public.user_preferences add constraint user_preferences_density check (density in ('comfortable', 'compact'));
