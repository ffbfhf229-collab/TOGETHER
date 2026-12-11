-- 0012 · Search indexes
--
-- Global search matches people by nickname / display name and posts by their
-- text with ILIKE '%term%'. Trigram (pg_trgm) GIN indexes keep those lookups
-- fast as the tables grow. pg_trgm ships with PostgreSQL and is a "trusted"
-- extension, so the database owner may create it.
-- Additive only: no existing data changes.

create extension if not exists pg_trgm;

create index if not exists profiles_nickname_trgm on public.profiles using gin (nickname gin_trgm_ops);
create index if not exists profiles_display_name_trgm on public.profiles using gin (display_name gin_trgm_ops);
create index if not exists posts_text_trgm on public.posts using gin ((coalesce(title, '') || ' ' || body) gin_trgm_ops);
create index if not exists clubs_name_trgm on public.clubs using gin (name gin_trgm_ops);
create index if not exists events_title_trgm on public.events using gin (title gin_trgm_ops);
