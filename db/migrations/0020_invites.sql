-- 0020 · Invitations
--
-- Members invite their friends to a community, a club or an event. Each
-- invitation is a row here plus an "invite" notification. An invitation never
-- lets anyone see more than they could anyway. It only changes one thing: when
-- an owner or moderator (community) or an owner or manager (club) invites a
-- friend, that friend can join without a separate approval step.
--
-- target_id points at communities, clubs or events depending on target_type;
-- rows whose target is gone are ignored by the app and cleaned up after 90 days.

create table public.invites (
  id          uuid primary key default gen_random_uuid(),
  target_type text not null,
  target_id   uuid not null,
  inviter_id  uuid not null references public.users (id) on delete cascade,
  invitee_id  uuid not null references public.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  constraint invites_target_type_check check (target_type in ('community', 'club', 'event')),
  constraint invites_not_self check (inviter_id <> invitee_id),
  constraint invites_unique unique (target_type, target_id, inviter_id, invitee_id)
);
create index invites_invitee_idx on public.invites (invitee_id, target_type, target_id);
create index invites_target_idx on public.invites (target_type, target_id);

alter table public.invites enable row level security;

-- Inviter and invitee see their own invitations; only the inviter creates them.
create policy invites_select on public.invites for select
  using (inviter_id = app.uid() or invitee_id = app.uid() or app.is_system() or app.is_staff());
create policy invites_insert on public.invites for insert
  with check (inviter_id = app.uid() or app.is_system());
create policy invites_delete on public.invites for delete
  using (inviter_id = app.uid() or invitee_id = app.uid() or app.is_system());

grant select, insert, delete on public.invites to together_app;
