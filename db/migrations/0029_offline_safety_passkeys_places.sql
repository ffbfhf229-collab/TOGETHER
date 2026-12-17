-- 0029: offline-activity eligibility, passkeys, structured places, community posts.
--
-- Additive only. No rows are deleted, no prices or plans change.
--  1. Participant verification gets an owner review step on top of the provider result.
--     A provider "verified" result alone no longer counts as approval for offline activities.
--  2. Guardian consent gets a scope, so a parent can approve offline activities separately.
--  3. Communities get an activity type (online / offline / hybrid), a language, a place and a schedule.
--  4. Events can be hybrid, carry the kind of public venue and an adult supervisor, and link to a city.
--  5. A city table (filled from GeoNames by scripts/import-places.mjs), linked from profiles, clubs,
--     communities and events. The old free-text city columns stay for display and old rows.
--  6. Passkeys (WebAuthn): only public keys and counters are stored. No biometric data reaches TOGETHER.
--  7. "community_post": any active member can post inside a community.

-- ─── 1. Owner review of verification results ────────────────────────────────
alter table public.participant_verifications
  add column review_status text not null default 'none',
  add column reviewed_by   uuid references public.users (id) on delete set null,
  add column reviewed_at   timestamptz,
  add column review_reason text,
  add column submitted_at  timestamptz,
  add constraint participant_verifications_review_check
    check (review_status in ('none', 'pending', 'approved', 'rejected', 'retry_requested', 'revoked')),
  add constraint participant_verifications_review_reason_length
    check (review_reason is null or char_length(review_reason) <= 500);

-- Anyone the provider already verified waits for the owner, instead of being approved silently.
update public.participant_verifications
   set review_status = 'pending', submitted_at = coalesce(verified_at, updated_at)
 where status = 'verified';

create index participant_verifications_review_idx
  on public.participant_verifications (review_status, submitted_at) where review_status = 'pending';

-- Every step of a member's verification, newest last. Only reasons, never document data.
create table public.verification_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id) on delete cascade,
  actor_id    uuid references public.users (id) on delete set null,
  action      text not null,
  reason      text,
  created_at  timestamptz not null default now(),
  constraint verification_events_action_check check (action in (
    'started', 'provider_verified', 'provider_rejected', 'approved', 'rejected', 'retry_requested', 'revoked', 'expired')),
  constraint verification_events_reason_length check (reason is null or char_length(reason) <= 500)
);
create index verification_events_user_idx on public.verification_events (user_id, created_at);
alter table public.verification_events enable row level security;
create policy verification_events_select on public.verification_events for select
  using (user_id = app.uid() or app.is_system() or app.is_admin());
create policy verification_events_write on public.verification_events for all
  using (app.is_system()) with check (app.is_system());
grant select, insert on public.verification_events to together_app;

-- ─── 2. Guardian consent for offline activities ─────────────────────────────
alter table public.parental_consents
  add column scope text not null default 'account',
  add constraint parental_consents_scope_check check (scope in ('account', 'offline'));
alter table public.users add column guardian_offline_consent_at timestamptz;

-- ─── 3. Communities: activity type, language, place, schedule, posting ─────
alter table public.communities
  add column activity_type text not null default 'online',
  add column language      text,
  add column country_code  text,
  add column city_id       integer,
  add column city          text,
  add column schedule      jsonb,
  add column post_policy   text not null default 'members',
  add constraint communities_activity_type_check check (activity_type in ('online', 'offline', 'hybrid')),
  add constraint communities_language_format check (language is null or language ~ '^[a-z]{2}$'),
  add constraint communities_country_format check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  add constraint communities_city_length check (city is null or char_length(city) between 1 and 120),
  add constraint communities_post_policy_check check (post_policy in ('members', 'moderators')),
  add constraint communities_schedule_shape check (schedule is null or (jsonb_typeof(schedule) = 'object' and pg_column_size(schedule) < 512)),
  -- Online communities never carry a physical place.
  add constraint communities_online_no_place check (activity_type <> 'online' or (city_id is null and city is null));

-- Communities that already meet in person keep doing so: they become hybrid.
update public.communities c set activity_type = 'hybrid'
 where exists (select 1 from public.events e where e.community_id = c.id and e.location_type = 'in_person');

-- ─── 4. Events: hybrid, public venue kind, supervisor, city ─────────────────
alter table public.events drop constraint events_location_type_check;
alter table public.events add constraint events_location_type_check check (location_type in ('in_person', 'online', 'hybrid'));
alter table public.events drop constraint events_online_needs_url;
alter table public.events add constraint events_online_needs_url check (location_type = 'in_person' or online_url is not null);
alter table public.events
  add column venue_kind    text,
  add column supervisor_id uuid references public.users (id) on delete set null,
  add column city_id       integer,
  add constraint events_venue_kind_check check (venue_kind is null or venue_kind in (
    'sports_facility', 'park', 'cafe', 'library', 'community_centre', 'gaming_venue', 'school', 'club_venue', 'other_public'));

-- ─── 5. Places ──────────────────────────────────────────────────────────────
-- id is the GeoNames geonameid (stable, public). search holds lower-case, accent-free
-- name, ASCII name and alternate names, so "Koln", "Köln" and "Cologne" all match.
create table public.places_cities (
  id           integer primary key,
  name         text not null,
  ascii_name   text not null,
  country_code text not null,
  admin1       text,
  population   integer not null default 0,
  lat          real not null,
  lng          real not null,
  search       text not null,
  constraint places_cities_country_format check (country_code ~ '^[A-Z]{2}$')
);
create index places_cities_country_idx on public.places_cities (country_code, population desc);
create index places_cities_search_trgm on public.places_cities using gin (search gin_trgm_ops);
alter table public.places_cities enable row level security;
create policy places_cities_select on public.places_cities for select using (true);
create policy places_cities_write on public.places_cities for all using (app.is_system()) with check (app.is_system());
grant select on public.places_cities to together_app;

-- Where the data came from and when it was loaded (shown in the admin console).
create table public.places_meta (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.places_meta enable row level security;
create policy places_meta_select on public.places_meta for select using (true);
create policy places_meta_write on public.places_meta for all using (app.is_system()) with check (app.is_system());
grant select on public.places_meta to together_app;

alter table public.profiles add column city_id integer references public.places_cities (id) on delete set null;
alter table public.clubs add column city_id integer references public.places_cities (id) on delete set null;
alter table public.communities add constraint communities_city_fk foreign key (city_id) references public.places_cities (id) on delete set null;
alter table public.events add constraint events_city_fk foreign key (city_id) references public.places_cities (id) on delete set null;

-- ─── 6. Passkeys (WebAuthn) ─────────────────────────────────────────────────
create table public.passkeys (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.users (id) on delete cascade,
  credential_id  text not null,
  public_key     bytea not null,
  algorithm      integer not null,
  sign_count     bigint not null default 0,
  transports     text[] not null default '{}',
  name           text not null default 'Passkey',
  backed_up      boolean not null default false,
  created_at     timestamptz not null default now(),
  last_used_at   timestamptz,
  constraint passkeys_credential_length check (char_length(credential_id) between 16 and 1400),
  constraint passkeys_name_length check (char_length(name) between 1 and 60),
  constraint passkeys_algorithm_check check (algorithm in (-7, -257, -8))
);
create unique index passkeys_credential_key on public.passkeys (credential_id);
create index passkeys_user_idx on public.passkeys (user_id);
alter table public.passkeys enable row level security;
create policy passkeys_select on public.passkeys for select using (user_id = app.uid() or app.is_system());
create policy passkeys_write on public.passkeys for all using (app.is_system()) with check (app.is_system());
grant select, insert, update, delete on public.passkeys to together_app;

-- One-time challenges. Login challenges have no user until the passkey answers.
create table public.webauthn_challenges (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references public.users (id) on delete cascade,
  purpose     text not null,
  challenge   text not null,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now(),
  constraint webauthn_challenges_purpose_check check (purpose in ('register', 'login', 'reauth'))
);
create index webauthn_challenges_expires_idx on public.webauthn_challenges (expires_at);
alter table public.webauthn_challenges enable row level security;
create policy webauthn_challenges_all on public.webauthn_challenges for all using (app.is_system()) with check (app.is_system());
grant select, insert, update, delete on public.webauthn_challenges to together_app;

-- Sensitive account actions ask for a fresh confirmation (password or passkey).
alter table public.sessions add column reauth_at timestamptz;

-- ─── 7. Community posts ─────────────────────────────────────────────────────
alter table public.posts drop constraint posts_type_check;
alter table public.posts add constraint posts_type_check
  check (type in ('text', 'photo', 'video', 'question', 'teammates', 'football_team', 'event_participants',
                  'community_announcement', 'community_post', 'club_announcement'));
alter table public.posts drop constraint posts_announcement_scope;
alter table public.posts add constraint posts_announcement_scope check (
  (type in ('community_announcement', 'community_post') and community_id is not null) or
  (type = 'club_announcement' and club_id is not null) or
  (type not in ('community_announcement', 'community_post', 'club_announcement'))
);
