-- 0019 · Online events
--
-- An event now takes place either at a place ("in_person", what every existing
-- event is) or online. Online events keep their meeting link in online_url.
-- The API only returns the link to registered participants and organisers;
-- everyone else sees "Online" and the link once they register.
--
-- Additive only: existing rows get location_type = 'in_person' and no link.

alter table public.events
  add column location_type text not null default 'in_person',
  add column online_url text;

alter table public.events
  add constraint events_location_type_check check (location_type in ('in_person', 'online')),
  add constraint events_online_url_check check (online_url is null or (char_length(online_url) <= 500 and online_url ~ '^https://')),
  add constraint events_online_needs_url check (location_type <> 'online' or online_url is not null);
