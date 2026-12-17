-- TOGETHER ADMIN (together-admin/): the project owner's private control centre.
--
-- Two groups of tables:
--
--   owner_admin.*   private to the owner dashboard. The app role together_app gets no
--                   USAGE on this schema, so a compromise of the public app can never
--                   read the owner's password hash, sessions, security events or audit log.
--                   The dashboard connects with the database owner connection instead.
--
--   public.platform_settings, feature_flags, announcements, app_releases
--                   written only by the dashboard; the public app may read the published
--                   parts (Row Level Security) to honour registrations/maintenance/feature
--                   switches and to show announcements.
--   public.system_errors, job_runs
--                   written by the public app (error reports, background housekeeping),
--                   read only by the dashboard.

create schema if not exists owner_admin;
revoke all on schema owner_admin from public;

-- Exactly one owner, ever: the primary key is pinned to 1, so a second row is impossible.
create table owner_admin.owner (
  id                   smallint primary key default 1,
  admin_id             uuid not null default gen_random_uuid(),
  display_name         text not null default 'Owner',
  password_hash        text not null,
  password_changed_at  timestamptz,
  totp_secret          text,
  totp_pending         text,
  totp_enabled_at      timestamptz,
  totp_last_step       bigint,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint owner_singleton check (id = 1),
  constraint owner_hash_format check (password_hash like 'scrypt$%'),
  constraint owner_display_name_len check (char_length(display_name) between 1 and 60)
);

create table owner_admin.sessions (
  id              text primary key,
  stage           text not null,
  created_at      timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  expires_at      timestamptz not null,
  ip              text,
  user_agent      text,
  revoked_at      timestamptz,
  revoked_reason  text,
  constraint sessions_stage_check check (stage in ('mfa', 'active'))
);
create index sessions_created_idx on owner_admin.sessions (created_at desc);

-- Brute-force protection: one row per client address plus one global row.
create table owner_admin.login_throttle (
  key           text primary key,
  failures      integer not null default 0,
  window_start  timestamptz not null default now(),
  locked_until  timestamptz,
  lockouts      integer not null default 0,
  updated_at    timestamptz not null default now()
);

create table owner_admin.auth_events (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  kind        text not null,
  ip          text,
  user_agent  text,
  session_id  text,
  detail      jsonb not null default '{}'
);
create index auth_events_at_idx on owner_admin.auth_events (at desc);
create index auth_events_kind_idx on owner_admin.auth_events (kind, at desc);

-- Append-only, hash-chained audit log of every administrative action.
create table owner_admin.audit_log (
  id           bigint generated always as identity primary key,
  seq          bigint not null unique,
  at           timestamptz not null default clock_timestamp(),
  admin_id     uuid,
  action       text not null,
  target_type  text,
  target_id    text,
  reason       text,
  metadata     jsonb not null default '{}',
  ip           text,
  prev_hash    text not null,
  hash         text not null
);
create index audit_log_at_idx on owner_admin.audit_log (at desc);
create index audit_log_target_idx on owner_admin.audit_log (target_type, target_id);

create function owner_admin.audit_digest(prev text, seq bigint, at timestamptz, admin_id uuid, action text,
                                         target_type text, target_id text, reason text, metadata jsonb, ip text)
returns text language sql stable as $$
  select encode(sha256(convert_to(concat_ws('|', prev, seq::text,
           to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), coalesce(admin_id::text, ''), action,
           coalesce(target_type, ''), coalesce(target_id, ''), coalesce(reason, ''), metadata::text, coalesce(ip, '')), 'UTF8')), 'hex')
$$;

create function owner_admin.audit_chain() returns trigger language plpgsql as $$
declare
  last_seq bigint;
  last_hash text;
begin
  -- Serialise writers so every entry links to the one committed before it.
  perform pg_advisory_xact_lock(hashtext('owner_admin.audit_log'));
  select a.seq, a.hash into last_seq, last_hash from owner_admin.audit_log a order by a.seq desc limit 1;
  new.seq := coalesce(last_seq, 0) + 1;
  new.at := clock_timestamp();
  new.prev_hash := coalesce(last_hash, repeat('0', 64));
  new.hash := owner_admin.audit_digest(new.prev_hash, new.seq, new.at, new.admin_id, new.action,
                                       new.target_type, new.target_id, new.reason, new.metadata, new.ip);
  return new;
end $$;
create trigger audit_log_chain before insert on owner_admin.audit_log
  for each row execute function owner_admin.audit_chain();

-- Returns how many entries verified and the first entry whose hash or link is wrong (null: intact).
create function owner_admin.verify_audit_chain() returns table (checked bigint, first_broken bigint)
language plpgsql stable as $$
declare
  r record;
  prev text := repeat('0', 64);
  n bigint := 0;
begin
  for r in select * from owner_admin.audit_log order by seq loop
    if r.prev_hash <> prev or r.hash <> owner_admin.audit_digest(r.prev_hash, r.seq, r.at, r.admin_id, r.action,
                                                                  r.target_type, r.target_id, r.reason, r.metadata, r.ip) then
      checked := n; first_broken := r.seq; return next; return;
    end if;
    prev := r.hash;
    n := n + 1;
  end loop;
  checked := n; first_broken := null; return next;
end $$;

-- Moderation decisions taken in the dashboard. Never updated or deleted; a later
-- decision (unban, appeal outcome) is a new row. No foreign key: the record stays
-- even when the member's account is deleted.
create table owner_admin.moderation_actions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  username    text,
  kind        text not null,
  reason      text not null,
  expires_at  timestamptz,
  metadata    jsonb not null default '{}',
  admin_id    uuid not null,
  created_at  timestamptz not null default now(),
  constraint moderation_kind_check check (kind in ('warning', 'suspension', 'ban', 'unban', 'note', 'appeal_upheld', 'appeal_overturned')),
  constraint moderation_reason_len check (char_length(reason) between 3 and 1000)
);
create index moderation_actions_user_idx on owner_admin.moderation_actions (user_id, created_at desc);
create index moderation_actions_created_idx on owner_admin.moderation_actions (created_at desc);

create function owner_admin.forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '%.% is append-only', tg_table_schema, tg_table_name using errcode = '42501';
end $$;
create trigger audit_log_no_change before update or delete on owner_admin.audit_log
  for each row execute function owner_admin.forbid_change();
create trigger audit_log_no_truncate before truncate on owner_admin.audit_log
  for each statement execute function owner_admin.forbid_change();
create trigger moderation_no_change before update or delete on owner_admin.moderation_actions
  for each row execute function owner_admin.forbid_change();
create trigger moderation_no_truncate before truncate on owner_admin.moderation_actions
  for each statement execute function owner_admin.forbid_change();
create trigger auth_events_no_change before update or delete on owner_admin.auth_events
  for each row execute function owner_admin.forbid_change();
create trigger auth_events_no_truncate before truncate on owner_admin.auth_events
  for each statement execute function owner_admin.forbid_change();

-- Source-code deployments requested from the dashboard (status as reported by the host).
create table owner_admin.deployments (
  id                  uuid primary key default gen_random_uuid(),
  provider            text not null default 'render',
  provider_deploy_id  text,
  kind                text not null,
  commit_sha          text,
  release_id          uuid,
  status              text not null,
  error               text,
  requested_at        timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  finished_at         timestamptz,
  constraint deployments_kind_check check (kind in ('deploy', 'rollback')),
  constraint deployments_commit_format check (commit_sha is null or commit_sha ~ '^[0-9a-f]{7,40}$')
);
create index deployments_requested_idx on owner_admin.deployments (requested_at desc);

-- ---------------------------------------------------------------------------
-- Platform switches the public app honours.

create table public.platform_settings (
  id                   smallint primary key default 1,
  registrations_open   boolean not null default true,
  maintenance_mode     boolean not null default false,
  maintenance_message  text not null default '',
  updated_at           timestamptz not null default now(),
  constraint platform_settings_singleton check (id = 1),
  constraint platform_settings_message_len check (char_length(maintenance_message) <= 300)
);
insert into public.platform_settings (id) values (1);

create table public.feature_flags (
  key          text primary key,
  label        text not null,
  description  text not null default '',
  enabled      boolean not null default true,
  updated_at   timestamptz not null default now(),
  constraint feature_flags_key_format check (key ~ '^[a-z][a-z0-9_]{1,39}$')
);
insert into public.feature_flags (key, label, description) values
  ('assistant',          'AI assistant',          'The TOGETHER assistant (/assistant).'),
  ('planet',             'Planet matching',       'Friend matching on the Planet.'),
  ('calls',              'Calls and voice rooms', 'Voice/video calls and community voice rooms.'),
  ('events_create',      'Event creation',        'Members can create new events.'),
  ('communities_create', 'Community creation',    'Members can create new communities.'),
  ('clubs_create',       'Club creation',         'Members can register new clubs.'),
  ('premium_checkout',   'Premium checkout',      'New Stripe checkouts for plans and promotions. Existing subscriptions keep working.'),
  ('invites',            'Invitations',           'Members can send new invitations.');

create table public.announcements (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  body          text not null default '',
  level         text not null default 'info',
  release_id    uuid,
  published_at  timestamptz,
  expires_at    timestamptz,
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  constraint announcements_title_len check (char_length(title) between 3 and 120),
  constraint announcements_body_len check (char_length(body) <= 1000),
  constraint announcements_level_check check (level in ('info', 'success', 'warning', 'critical'))
);
create index announcements_published_idx on public.announcements (published_at desc);

create table public.app_releases (
  id            uuid primary key default gen_random_uuid(),
  version       text not null unique,
  title         text not null,
  description   text not null default '',
  notes         jsonb not null default '[]',
  kind          text not null default 'content',
  status        text not null default 'draft',
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint app_releases_version_format check (version ~ '^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.-]{1,30})?$'),
  constraint app_releases_title_len check (char_length(title) between 3 and 120),
  constraint app_releases_description_len check (char_length(description) <= 2000),
  constraint app_releases_notes_array check (jsonb_typeof(notes) = 'array'),
  constraint app_releases_kind_check check (kind in ('content', 'source')),
  constraint app_releases_status_check check (status in ('draft', 'published'))
);

create table public.system_errors (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  message text not null,
  code    text,
  path    text,
  method  text,
  route   text,
  type    text,
  digest  text,
  stack   text
);
create index system_errors_at_idx on public.system_errors (at desc);

create table public.job_runs (
  name              text primary key,
  last_started_at   timestamptz,
  last_finished_at  timestamptz,
  last_status       text,
  last_error        text,
  last_duration_ms  integer,
  runs              bigint not null default 0,
  failures          bigint not null default 0
);

-- New public tables inherit full access for together_app (default privileges in 0002);
-- narrow it to what the public app needs.
revoke insert, update, delete, truncate on public.platform_settings, public.feature_flags,
  public.announcements, public.app_releases from together_app;
revoke select, update, delete, truncate on public.system_errors from together_app;
revoke delete, truncate on public.job_runs from together_app;

alter table public.platform_settings enable row level security;
alter table public.feature_flags enable row level security;
alter table public.announcements enable row level security;
alter table public.app_releases enable row level security;
alter table public.system_errors enable row level security;
alter table public.job_runs enable row level security;

create policy platform_settings_read on public.platform_settings for select using (true);
create policy feature_flags_read on public.feature_flags for select using (true);
create policy announcements_read_published on public.announcements for select
  using (published_at is not null and published_at <= now() and archived_at is null and (expires_at is null or expires_at > now()));
create policy app_releases_read_published on public.app_releases for select using (status = 'published');
create policy system_errors_insert on public.system_errors for insert with check (true);
create policy job_runs_all on public.job_runs for all using (true) with check (true);
