-- Durable compensation for an account deletion if Firebase is unavailable.
create table public.firebase_deletion_queue (
  uid text primary key,
  created_at timestamptz not null default now(),
  attempts integer not null default 0,
  last_attempt_at timestamptz
);
alter table public.firebase_deletion_queue enable row level security;
create policy firebase_deletions_system on public.firebase_deletion_queue for all
using (app.is_system()) with check (app.is_system());
