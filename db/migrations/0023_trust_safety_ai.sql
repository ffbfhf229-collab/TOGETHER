-- Trust & Safety, participant verification and TOGETHER AI.
-- Additive only: new tables plus two boolean columns that default to false, so
-- existing accounts, posts, events and permissions behave exactly as before.

-- ─── Progressive enforcement ─────────────────────────────────────────────────
-- Every protective action taken against an account: warning → temporary
-- restriction → human review. Automatic sources can never ban: bans stay a
-- staff action on public.users (see the check constraint below).
create table public.safety_actions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id) on delete cascade,
  kind        text not null,
  scope       text not null default 'messaging',
  category    text not null,
  explanation text not null,
  source      text not null default 'automatic',
  created_by  uuid references public.users (id) on delete set null,
  starts_at   timestamptz not null default now(),
  ends_at     timestamptz,
  status      text not null default 'active',
  created_at  timestamptz not null default now(),
  constraint safety_actions_kind_check check (kind in ('warning', 'restriction', 'review')),
  constraint safety_actions_scope_check check (scope in ('messaging', 'restricted_chats', 'posting', 'account')),
  constraint safety_actions_source_check check (source in ('automatic', 'moderator')),
  constraint safety_actions_status_check check (status in ('active', 'lifted', 'overturned')),
  -- Automatic restrictions are always temporary (at most 7 days).
  constraint safety_actions_auto_temporary check (
    source <> 'automatic' or kind <> 'restriction' or (ends_at is not null and ends_at <= starts_at + interval '7 days')),
  constraint safety_actions_explanation_len check (char_length(explanation) <= 600)
);
create index safety_actions_user_idx on public.safety_actions (user_id, created_at desc);

-- ─── Contact-information filter decisions ───────────────────────────────────
-- Only the detection result is kept, never the message text (the sender can
-- add the text themselves when disputing a decision).
create table public.contact_filter_events (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  action          text not null,
  confidence      real not null,
  signals         text[] not null default '{}',
  explanation     text not null default '',
  disputed_at     timestamptz,
  outcome         text,
  created_at      timestamptz not null default now(),
  constraint contact_filter_action_check check (action in ('blocked', 'notice')),
  constraint contact_filter_outcome_check check (outcome is null or outcome in ('confirmed', 'false_positive')),
  constraint contact_filter_confidence_check check (confidence >= 0 and confidence <= 1)
);
create index contact_filter_events_user_idx on public.contact_filter_events (user_id, created_at desc);

-- ─── Appeals ────────────────────────────────────────────────────────────────
create table public.appeals (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id) on delete cascade,
  target_type text not null,
  target_id   uuid,
  message     text not null,
  quoted_text text,
  status      text not null default 'open',
  reviewer_id uuid references public.users (id) on delete set null,
  resolution  text,
  created_at  timestamptz not null default now(),
  handled_at  timestamptz,
  constraint appeals_target_check check (target_type in ('safety_action', 'contact_filter', 'account', 'content')),
  constraint appeals_status_check check (status in ('open', 'upheld', 'overturned', 'withdrawn')),
  constraint appeals_message_len check (char_length(message) between 10 and 1500),
  constraint appeals_quote_len check (quoted_text is null or char_length(quoted_text) <= 2000)
);
create index appeals_user_idx on public.appeals (user_id, created_at desc);
create index appeals_open_idx on public.appeals (created_at) where status = 'open';
-- One open appeal per decision.
create unique index appeals_one_open on public.appeals (user_id, target_type, coalesce(target_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status = 'open';

-- ─── Participant verification (external provider) ───────────────────────────
-- Holds the provider's outcome only: no ID documents, document numbers, photos
-- or birth dates from the provider are stored here.
create table public.participant_verifications (
  user_id          uuid primary key references public.users (id) on delete cascade,
  status           text not null default 'unverified',
  provider         text,
  provider_session text unique,
  age_band         text,
  failure_reason   text,
  verified_at      timestamptz,
  expires_at       timestamptz,
  updated_at       timestamptz not null default now(),
  constraint participant_verifications_status_check check (status in ('unverified', 'pending', 'verified', 'rejected', 'expired')),
  constraint participant_verifications_age_check check (age_band is null or age_band in ('under_16', '16_17', 'adult'))
);

alter table public.events add column requires_verification boolean not null default false;
alter table public.posts add column requires_verification boolean not null default false;

-- ─── TOGETHER AI ─────────────────────────────────────────────────────────────
create table public.ai_conversations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id) on delete cascade,
  title      text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_conversations_title_len check (char_length(title) <= 120)
);
create index ai_conversations_user_idx on public.ai_conversations (user_id, updated_at desc);

create table public.ai_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  user_id         uuid not null references public.users (id) on delete cascade,
  role            text not null,
  body            text not null,
  cards           jsonb not null default '[]',
  provider        text,
  created_at      timestamptz not null default now(),
  constraint ai_messages_role_check check (role in ('user', 'assistant')),
  constraint ai_messages_body_len check (char_length(body) <= 8000)
);
create index ai_messages_conversation_idx on public.ai_messages (conversation_id, created_at);

-- ─── Row level security ──────────────────────────────────────────────────────
alter table public.safety_actions enable row level security;
alter table public.contact_filter_events enable row level security;
alter table public.appeals enable row level security;
alter table public.participant_verifications enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

-- Members read their own records; only the account service (system) and staff write them.
create policy safety_actions_select on public.safety_actions for select
  using (user_id = app.uid() or app.is_system() or app.is_staff());
create policy safety_actions_write on public.safety_actions for all
  using (app.is_system() or app.is_staff()) with check (app.is_system() or app.is_staff());

create policy contact_filter_events_select on public.contact_filter_events for select
  using (user_id = app.uid() or app.is_system() or app.is_staff());
create policy contact_filter_events_write on public.contact_filter_events for all
  using (app.is_system() or app.is_staff()) with check (app.is_system() or app.is_staff());

create policy appeals_select on public.appeals for select
  using (user_id = app.uid() or app.is_system() or app.is_staff());
create policy appeals_insert on public.appeals for insert
  with check ((user_id = app.uid() and status = 'open' and reviewer_id is null and resolution is null) or app.is_system());
create policy appeals_update on public.appeals for update
  using (app.is_system() or app.is_staff()) with check (app.is_system() or app.is_staff());

create policy participant_verifications_select on public.participant_verifications for select
  using (user_id = app.uid() or app.is_system() or app.is_staff());
create policy participant_verifications_write on public.participant_verifications for all
  using (app.is_system()) with check (app.is_system());

-- AI conversations are private to their owner: not even staff read them.
create policy ai_conversations_owner on public.ai_conversations for all
  using (user_id = app.uid() or app.is_system()) with check (user_id = app.uid() or app.is_system());
create policy ai_messages_owner on public.ai_messages for all
  using (user_id = app.uid() or app.is_system()) with check (user_id = app.uid() or app.is_system());

grant select on public.safety_actions, public.contact_filter_events, public.participant_verifications to together_app;
grant insert, update on public.safety_actions, public.contact_filter_events to together_app;
grant select, insert, update on public.appeals to together_app;
grant insert, update on public.participant_verifications to together_app;
grant select, insert, update, delete on public.ai_conversations, public.ai_messages to together_app;
