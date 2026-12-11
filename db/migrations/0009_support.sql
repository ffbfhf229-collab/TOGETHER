-- ─── Support requests ("Report a problem" in Settings → Help) ───────────────
-- Members describe a problem; staff read and resolve it in Admin → Support.

create table public.support_requests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references public.users (id) on delete set null,
  category     text not null,
  message      text not null,
  page         text not null default '',
  user_agent   text not null default '',
  status       text not null default 'open',
  staff_note   text not null default '',
  resolved_by  uuid references public.users (id) on delete set null,
  resolved_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint support_requests_category_check check (category in ('bug','account','safety','billing','club','other')),
  constraint support_requests_message_length check (char_length(message) between 10 and 2000),
  constraint support_requests_page_length check (char_length(page) <= 200),
  constraint support_requests_ua_length check (char_length(user_agent) <= 300),
  constraint support_requests_status_check check (status in ('open','resolved')),
  constraint support_requests_note_length check (char_length(staff_note) <= 1000)
);
create index support_requests_open_idx on public.support_requests (status, created_at desc);
create index support_requests_user_idx on public.support_requests (user_id, created_at desc);

alter table public.support_requests enable row level security;

create policy support_requests_select on public.support_requests for select
  using (user_id = app.uid() or app.is_staff() or app.is_system());
create policy support_requests_insert on public.support_requests for insert
  with check (user_id = app.uid());
create policy support_requests_update on public.support_requests for update
  using (app.is_staff()) with check (app.is_staff());

grant select, insert, update on public.support_requests to together_app;
