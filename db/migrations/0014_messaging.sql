-- 0014 · Messaging: replies, reactions, edits, pinned and archived chats
--
-- messages.reply_to          – the message this one answers (null once that one is gone for good)
-- message_reactions          – one emoji per member per message, from a fixed set
-- message_edits              – earlier versions of edited messages (and of reported messages
--                              the sender deleted), readable by moderators only; purged after 30 days
-- conversation_members       – pinned_at (pinned chats sort first) and archived (moved out of the main list)
-- Only additions: every new column is nullable or has a default, existing rows keep their meaning.

alter table public.messages add column reply_to uuid references public.messages (id) on delete set null;
create index messages_reply_idx on public.messages (reply_to) where reply_to is not null;

create table public.message_reactions (
  message_id  uuid not null references public.messages (id) on delete cascade,
  user_id     uuid not null references public.users (id) on delete cascade,
  emoji       text not null,
  created_at  timestamptz not null default now(),
  primary key (message_id, user_id),
  constraint message_reactions_emoji_check check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉'))
);
create index message_reactions_user_idx on public.message_reactions (user_id);

create table public.message_edits (
  id             uuid primary key default gen_random_uuid(),
  message_id     uuid not null references public.messages (id) on delete cascade,
  previous_body  text not null,
  reason         text not null default 'edit',
  created_at     timestamptz not null default now(),
  constraint message_edits_reason_check check (reason in ('edit', 'delete')),
  constraint message_edits_body_length check (char_length(previous_body) <= 2000)
);
create index message_edits_message_idx on public.message_edits (message_id, created_at desc);
create index message_edits_age_idx on public.message_edits (created_at);

alter table public.conversation_members
  add column pinned_at timestamptz,
  add column archived boolean not null default false;

alter table public.message_reactions enable row level security;
alter table public.message_edits enable row level security;

-- Reactions are visible to everyone who can read the conversation; you can only
-- add, change or remove your own, and only on visible messages you could answer.
create policy message_reactions_select on public.message_reactions for select
  using (app.is_system() or app.is_staff()
         or exists (select 1 from public.messages m where m.id = message_id and app.can_read_conversation(m.conversation_id)));
create policy message_reactions_insert on public.message_reactions for insert
  with check (app.is_system()
              or (user_id = app.uid() and exists (
                    select 1 from public.messages m
                     where m.id = message_id and m.status = 'visible' and app.can_write_conversation(m.conversation_id))));
create policy message_reactions_update on public.message_reactions for update
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid() or app.is_system());
create policy message_reactions_delete on public.message_reactions for delete
  using (user_id = app.uid() or app.is_system());

-- Earlier versions are evidence for moderators, never shown to members.
create policy message_edits_select on public.message_edits for select
  using (app.is_staff() or app.is_system());
create policy message_edits_insert on public.message_edits for insert
  with check (app.is_system() or exists (select 1 from public.messages m where m.id = message_id and m.sender_id = app.uid()));
create policy message_edits_delete on public.message_edits for delete
  using (app.is_system());

grant select, insert, update, delete on public.message_reactions to together_app;
grant select, insert, delete on public.message_edits to together_app;
