-- E-mail verification by link OR by a 6-digit code.
-- The code is never stored: only an HMAC of (user id, code) keyed with the server secret,
-- so a copy of the database alone cannot be used to recover or brute-force codes offline.
-- A request (row) is single-use for both methods: whichever is used first consumes it.
-- `attempts` counts wrong codes; after 5 the request is closed and a new one must be sent.

alter table public.auth_tokens add column if not exists code_hash text;
alter table public.auth_tokens add column if not exists attempts integer not null default 0;
alter table public.auth_tokens drop constraint if exists auth_tokens_attempts_range;
alter table public.auth_tokens add constraint auth_tokens_attempts_range check (attempts between 0 and 10);

-- The open verification request of a member is looked up by user and kind.
create index if not exists auth_tokens_open_idx on public.auth_tokens (user_id, kind, created_at desc) where used_at is null;
