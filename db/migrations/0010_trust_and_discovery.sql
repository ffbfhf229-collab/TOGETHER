-- 0010: configurable age & consent policy with parental-consent records,
-- club verification follow-ups ("additional information required") with a
-- full history, feed feedback for the recommender, and availability for
-- friend matching.

-- ════════════════════════════════════════════════════════════════════════════
-- 1. Age and consent policy (per jurisdiction, edited by admins)
-- ════════════════════════════════════════════════════════════════════════════
-- The product rule (parental consent below 14) is the '*' default. It is NOT
-- proof of legal compliance: GDPR Art. 8 lets each EU state set the age of
-- digital consent between 13 and 16 (Germany: 16) where processing relies on
-- consent. Add a row per country once legal review has decided.
create table public.consent_policies (
  jurisdiction   text primary key,
  minimum_age    integer not null,
  consent_age    integer not null,
  policy_version text not null,
  legal_note     text not null default '',
  updated_by     uuid references public.users (id) on delete set null,
  updated_at     timestamptz not null default now(),
  constraint consent_policies_jurisdiction_format check (jurisdiction = '*' or jurisdiction ~ '^[A-Z]{2}$'),
  constraint consent_policies_ages check (minimum_age between 13 and 21 and consent_age between minimum_age and 21),
  constraint consent_policies_note_length check (char_length(legal_note) <= 1000)
);
insert into public.consent_policies (jurisdiction, minimum_age, consent_age, policy_version, legal_note) values
  ('*', 13, 14, '2026-12',
   'TOGETHER product policy: a parent or guardian must consent for members under 14. Pending legal review; not legal advice. GDPR Art. 8 lets member states set the digital consent age between 13 and 16 (Germany: 16) where processing is based on consent.');

-- Where the member lives decides which policy applies (asked at sign-up).
alter table public.users add column residence_country text;
alter table public.users add constraint users_residence_country_format check (residence_country is null or residence_country ~ '^[A-Z]{2}$');
update public.users u set residence_country = p.country_code
  from public.profiles p where p.user_id = u.id and p.country_code is not null and u.residence_country is null;

-- Plain SQL (no SET clause) so the planner can inline it into the members view.
create or replace function app.consent_age(p_country text) returns integer
language sql stable as $$
  select cp.consent_age from public.consent_policies cp
   where cp.jurisdiction = coalesce(p_country, '*') or cp.jurisdiction = '*'
   order by (cp.jurisdiction = '*')
   limit 1
$$;

create or replace view public.members as
select
  u.id,
  u.status,
  u.role,
  u.plan,
  u.created_at,
  u.last_active_at,
  u.email_verified_at is not null as email_verified,
  date_part('year', age(u.birth_date))::int as age,
  (u.birth_date > current_date - interval '18 years') as is_minor,
  (u.birth_date > current_date - make_interval(years => app.consent_age(u.residence_country)) and u.guardian_consent_at is null) as needs_guardian
from public.users u
where u.deleted_at is null;

-- Every consent request and decision, with the policy that applied.
create table public.parental_consents (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users (id) on delete cascade,
  guardian_email      text not null,
  status              text not null default 'pending',
  jurisdiction        text not null,
  consent_age         integer not null,
  policy_version      text not null,
  requested_at        timestamptz not null default now(),
  decided_at          timestamptz,
  decision_ip_hash    text,
  decision_user_agent text,
  constraint parental_consents_status_check check (status in ('pending','granted','declined','superseded','expired')),
  constraint parental_consents_email_length check (char_length(guardian_email) <= 254)
);
create index parental_consents_user_idx on public.parental_consents (user_id, requested_at desc);

-- Existing requests become records (the old rule was "under 16").
insert into public.parental_consents (user_id, guardian_email, status, jurisdiction, consent_age, policy_version, requested_at, decided_at)
select u.id, u.guardian_email,
       case when u.guardian_consent_at is not null then 'granted' else 'pending' end,
       coalesce(u.residence_country, '*'), 16, u.policy_version, u.created_at, u.guardian_consent_at
  from public.users u
 where u.guardian_email is not null;

alter table public.consent_policies enable row level security;
alter table public.parental_consents enable row level security;
-- The policy is public: sign-up shows it before an account exists.
create policy consent_policies_select on public.consent_policies for select using (true);
create policy consent_policies_write on public.consent_policies for all using (app.is_admin()) with check (app.is_admin());
create policy parental_consents_select on public.parental_consents for select
  using (app.is_system() or app.is_staff() or user_id = app.uid());
create policy parental_consents_write on public.parental_consents for all
  using (app.is_system()) with check (app.is_system());

-- ════════════════════════════════════════════════════════════════════════════
-- 2. Club verification: "additional information required" and history
-- ════════════════════════════════════════════════════════════════════════════
alter table public.clubs drop constraint clubs_status_check;
alter table public.clubs add constraint clubs_status_check
  check (status in ('pending','under_review','needs_info','verified','rejected','suspended'));
alter table public.club_verifications drop constraint club_verifications_status_check;
alter table public.club_verifications add constraint club_verifications_status_check
  check (status in ('pending','under_review','needs_info','approved','rejected'));
alter table public.club_verifications
  add column info_request      text,
  add column info_requested_at timestamptz,
  add column info_response     text,
  add column info_responded_at timestamptz;
alter table public.club_verifications add constraint club_verifications_info_length
  check (char_length(coalesce(info_request, '')) <= 2000 and char_length(coalesce(info_response, '')) <= 2000);

create table public.club_verification_events (
  id              bigint generated always as identity primary key,
  club_id         uuid not null references public.clubs (id) on delete cascade,
  verification_id uuid references public.club_verifications (id) on delete set null,
  actor_id        uuid references public.users (id) on delete set null,
  event           text not null,
  note            text not null default '',
  internal        boolean not null default false,
  created_at      timestamptz not null default now(),
  constraint club_verification_events_event_check check (event in (
    'submitted','resubmitted','review_started','checklist','info_requested','info_provided',
    'approved','rejected','suspended','reinstated','note')),
  constraint club_verification_events_note_length check (char_length(note) <= 2000)
);
create index club_verification_events_club_idx on public.club_verification_events (club_id, created_at desc);

-- History for applications that already exist.
insert into public.club_verification_events (club_id, verification_id, actor_id, event, created_at)
select club_id, id, submitted_by, 'submitted', created_at from public.club_verifications;
insert into public.club_verification_events (club_id, verification_id, actor_id, event, note, created_at)
select club_id, id, reviewer_id, case status when 'approved' then 'approved' else 'rejected' end, coalesce(decision_reason, ''), decided_at
  from public.club_verifications where status in ('approved','rejected') and decided_at is not null;

alter table public.club_verification_events enable row level security;
-- Owners see their club's timeline, except internal reviewer notes.
create policy club_verification_events_select on public.club_verification_events for select using (
  app.is_system() or app.is_staff()
  or (not internal and exists (select 1 from public.clubs c where c.id = club_id and c.owner_id = app.uid())));
create policy club_verification_events_insert on public.club_verification_events for insert
  with check (app.is_system() or app.is_staff());

-- ════════════════════════════════════════════════════════════════════════════
-- 3. Feed feedback for the recommender
-- ════════════════════════════════════════════════════════════════════════════
create table public.feed_feedback (
  user_id     uuid not null references public.users (id) on delete cascade,
  post_id     uuid references public.posts (id) on delete cascade,
  author_id   uuid references public.users (id) on delete cascade,
  category_id text references public.interests (id) on delete set null,
  kind        text not null,
  created_at  timestamptz not null default now(),
  constraint feed_feedback_kind_check check (kind in ('not_interested','less_from_author'))
);
create unique index feed_feedback_post_key on public.feed_feedback (user_id, post_id) where kind = 'not_interested';
create unique index feed_feedback_author_key on public.feed_feedback (user_id, author_id) where kind = 'less_from_author';
create index feed_feedback_user_idx on public.feed_feedback (user_id, created_at desc);

alter table public.feed_feedback enable row level security;
create policy feed_feedback_own on public.feed_feedback for all
  using (user_id = app.uid() or app.is_system()) with check (user_id = app.uid() or app.is_system());

-- ════════════════════════════════════════════════════════════════════════════
-- 4. Availability and compatibility for friend matching
-- ════════════════════════════════════════════════════════════════════════════
alter table public.profiles add column availability text[] not null default '{}';
alter table public.profiles add constraint profiles_availability_check
  check (availability <@ array['mornings','afternoons','evenings','weekends']::text[]);
alter table public.friend_matches add column compatibility integer;
alter table public.friend_matches add column match_reasons text[] not null default '{}';
alter table public.friend_matches add constraint friend_matches_compatibility_range check (compatibility is null or compatibility between 0 and 100);

grant select, insert, update, delete on public.consent_policies, public.parental_consents,
  public.club_verification_events, public.feed_feedback to together_app;
grant usage, select on all sequences in schema public to together_app;
