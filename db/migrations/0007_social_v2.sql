-- ════════════════════════════════════════════════════════════════════════════
-- TOGETHER · 0007 · Planet matching, calls, voice messages, club membership
--                   requests and photos, member preferences
--
-- Additive only: no existing data is removed. Existing club members keep
-- status 'active'; existing clubs keep open membership.
-- ════════════════════════════════════════════════════════════════════════════

-- ─── Media: voice notes and club photo galleries ────────────────────────────
alter table public.media drop constraint media_purpose_check;
alter table public.media add constraint media_purpose_check check (purpose in (
  'avatar','cover','post','message','voice','club_logo','club_cover','club_photo','community_avatar','event_cover','verification'));
alter table public.media drop constraint media_kind_check;
alter table public.media add constraint media_kind_check check (kind in ('image','video','audio','document'));
alter table public.media add column duration_ms integer;
alter table public.media add constraint media_duration_check check (duration_ms is null or duration_ms between 0 and 600000);

-- ─── Messages: voice notes and call records ─────────────────────────────────
alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('text','image','audio','post','system','call'));

-- ─── Conversations: temporary introduction chats from Planet matching ───────
alter table public.conversations drop constraint conversations_kind_check;
alter table public.conversations add constraint conversations_kind_check check (kind in ('direct','group','channel','intro'));
alter table public.conversations add column closed_at timestamptz;

create or replace function app.can_read_conversation(p_conversation uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.conversations c
     where c.id = p_conversation
       and (
         (c.kind in ('direct', 'group', 'intro') and exists (
            select 1 from public.conversation_members m
             where m.conversation_id = c.id and m.user_id = app.uid()))
         or (c.kind = 'channel' and app.can_read_community(c.community_id))
       )
  )
$$;

create or replace function app.can_write_conversation(p_conversation uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.conversations c
     where c.id = p_conversation
       and c.closed_at is null
       and (
         (c.kind in ('direct', 'group', 'intro') and exists (
            select 1 from public.conversation_members m
             where m.conversation_id = c.id and m.user_id = app.uid()))
         or (c.kind = 'channel' and app.community_role(c.community_id) is not null)
       )
  )
$$;

-- ─── Planet: real-time friend matching ──────────────────────────────────────
create table public.friend_matches (
  id               uuid primary key default gen_random_uuid(),
  user_a           uuid not null references public.users (id) on delete cascade,
  user_b           uuid not null references public.users (id) on delete cascade,
  conversation_id  uuid references public.conversations (id) on delete set null,
  shared_interests text[] not null default '{}',
  a_decision       text not null default 'pending',
  b_decision       text not null default 'pending',
  status           text not null default 'open',
  created_at       timestamptz not null default now(),
  decided_at       timestamptz,
  expires_at       timestamptz not null default now() + interval '24 hours',
  constraint friend_matches_pair check (user_a < user_b),
  constraint friend_matches_decision_check check (a_decision in ('pending','accepted','declined') and b_decision in ('pending','accepted','declined')),
  constraint friend_matches_status_check check (status in ('open','friends','declined','expired'))
);
create index friend_matches_a_idx on public.friend_matches (user_a, created_at desc);
create index friend_matches_b_idx on public.friend_matches (user_b, created_at desc);
create index friend_matches_open_idx on public.friend_matches (expires_at) where status = 'open';

create table public.friend_match_queue (
  user_id      uuid primary key references public.users (id) on delete cascade,
  filters      jsonb not null default '{}',
  status       text not null default 'searching',
  match_id     uuid references public.friend_matches (id) on delete set null,
  started_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '10 minutes',
  last_seen_at timestamptz not null default now(),
  constraint friend_match_queue_status_check check (status in ('searching','matched','stopped','expired'))
);
create index friend_match_queue_searching_idx on public.friend_match_queue (started_at) where status = 'searching';

-- ─── 1:1 voice and video calls (WebRTC, peer-to-peer) ───────────────────────
create table public.calls (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  caller_id       uuid references public.users (id) on delete set null,
  callee_id       uuid references public.users (id) on delete set null,
  kind            text not null,
  status          text not null default 'ringing',
  created_at      timestamptz not null default now(),
  answered_at     timestamptz,
  ended_at        timestamptz,
  constraint calls_kind_check check (kind in ('audio','video')),
  constraint calls_status_check check (status in ('ringing','active','ended','declined','missed','failed'))
);
create index calls_callee_idx on public.calls (callee_id, created_at desc);
create index calls_caller_idx on public.calls (caller_id, created_at desc);
create index calls_live_idx on public.calls (created_at) where status in ('ringing', 'active');

create table public.call_signals (
  id         bigint generated always as identity primary key,
  call_id    uuid not null references public.calls (id) on delete cascade,
  from_user  uuid not null references public.users (id) on delete cascade,
  to_user    uuid not null references public.users (id) on delete cascade,
  payload    jsonb not null,
  created_at timestamptz not null default now()
);
create index call_signals_to_idx on public.call_signals (to_user, id);

-- ─── Clubs: membership requests, activities, photo gallery ──────────────────
alter table public.club_members add column status text not null default 'active';
alter table public.club_members add constraint club_members_status_check check (status in ('active','pending'));
alter table public.club_members add column message text not null default '';
alter table public.club_members add constraint club_members_message_length check (char_length(message) <= 500);

alter table public.clubs add column membership_mode text not null default 'open';
alter table public.clubs add constraint clubs_membership_mode_check check (membership_mode in ('open','approval'));
alter table public.clubs add column membership_info text not null default '';
alter table public.clubs add constraint clubs_membership_info_length check (char_length(membership_info) <= 1000);
alter table public.clubs add column activities text[] not null default '{}';
alter table public.clubs add constraint clubs_activities_count check (cardinality(activities) <= 20);

create table public.club_photos (
  id         uuid primary key default gen_random_uuid(),
  club_id    uuid not null references public.clubs (id) on delete cascade,
  media_id   uuid not null references public.media (id) on delete cascade,
  caption    text not null default '',
  added_by   uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint club_photos_caption_length check (char_length(caption) <= 140)
);
create index club_photos_club_idx on public.club_photos (club_id, created_at desc);

-- Pending applicants have no rights in the club.
create or replace function app.club_role(p_club uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.club_members where club_id = p_club and user_id = app.uid() and status = 'active'
$$;

create or replace function app.on_club_member() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.clubs c
     set member_count = (select count(*) from public.club_members m where m.club_id = c.id and m.status = 'active')
   where c.id = coalesce(new.club_id, old.club_id);
  return null;
end;
$$;
drop trigger club_members_counter on public.club_members;
create trigger club_members_counter after insert or update of status or delete on public.club_members
  for each row execute function app.on_club_member();

-- ─── Profiles: display name ─────────────────────────────────────────────────
alter table public.profiles add column display_name text;
alter table public.profiles add constraint profiles_display_name_length check (display_name is null or char_length(display_name) between 1 and 40);

-- ─── Member preferences (appearance, app icon, notification types) ──────────
create table public.user_preferences (
  user_id    uuid primary key references public.users (id) on delete cascade,
  accent     text,
  motion     text not null default 'system',
  app_icon   text not null default 'original',
  notify     jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  constraint user_preferences_accent check (accent is null or accent in ('blue','violet','pink','orange','green','teal')),
  constraint user_preferences_motion check (motion in ('system','full','reduced')),
  constraint user_preferences_icon check (app_icon in ('original','minimal','dark','light','gradient','planet'))
);
create trigger user_preferences_set_updated_at before update on public.user_preferences
  for each row execute function app.set_updated_at();

-- ─── Row Level Security for the new tables ──────────────────────────────────
alter table public.friend_matches enable row level security;
alter table public.friend_match_queue enable row level security;
alter table public.calls enable row level security;
alter table public.call_signals enable row level security;
alter table public.club_photos enable row level security;
alter table public.user_preferences enable row level security;

-- Matching itself runs as 'system' on the server (it must compare searchers);
-- members can only read their own queue entry and their own matches.
create policy friend_match_queue_own on public.friend_match_queue for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid() or app.is_system());
create policy friend_matches_select on public.friend_matches for select
  using (app.uid() in (user_a, user_b) or app.is_staff());
create policy friend_matches_write on public.friend_matches for all
  using (app.is_system()) with check (app.is_system());

create policy calls_select on public.calls for select
  using (app.uid() in (caller_id, callee_id) or app.is_staff());
create policy calls_insert on public.calls for insert
  with check (caller_id = app.uid() and app.can_write_conversation(conversation_id));
create policy calls_update on public.calls for update
  using (app.uid() in (caller_id, callee_id) or app.is_system())
  with check (app.uid() in (caller_id, callee_id) or app.is_system());

create policy call_signals_select on public.call_signals for select
  using (to_user = app.uid() or from_user = app.uid() or app.is_system());
create policy call_signals_insert on public.call_signals for insert
  with check (from_user = app.uid());
create policy call_signals_delete on public.call_signals for delete
  using (to_user = app.uid() or from_user = app.uid() or app.is_system());

create policy club_photos_select on public.club_photos for select using (app.uid() is not null or app.is_system());
create policy club_photos_write on public.club_photos for all
  using (app.club_role(club_id) in ('owner', 'manager') or app.is_staff())
  with check (app.club_role(club_id) in ('owner', 'manager') or app.is_staff());

create policy user_preferences_own on public.user_preferences for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid() or app.is_system());

grant select, insert, update, delete on public.friend_matches, public.friend_match_queue, public.calls,
  public.call_signals, public.club_photos, public.user_preferences to together_app;
grant usage, select on all sequences in schema public to together_app;
