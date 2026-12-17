-- 0028: feed preferences, and Questions & Answers.
--
-- user_preferences.feed: what a member wants in For you (which kinds of posts,
--   languages and favourite games). Read by the ranking in src/server/ranking.ts.
-- posts.question_category: the subject of a question (Technology, Gaming, …).
-- posts.accepted_comment_id: the answer the asker marked as the one that helped.
-- comment_likes: likes on comments, so good answers can rise.
--
-- Only additions: no existing column, row or rule is changed or removed.

alter table public.user_preferences add column if not exists feed jsonb not null default '{}';
alter table public.user_preferences drop constraint if exists user_preferences_feed_object;
alter table public.user_preferences add constraint user_preferences_feed_object check (jsonb_typeof(feed) = 'object');

alter table public.posts add column if not exists question_category text;
alter table public.posts add column if not exists accepted_comment_id uuid references public.comments (id) on delete set null;
alter table public.posts drop constraint if exists posts_question_category_check;
alter table public.posts add constraint posts_question_category_check check (
  question_category is null
  or (type = 'question' and question_category in ('technology','gaming','education','software','lifestyle','sports','communities','other'))
);
alter table public.posts drop constraint if exists posts_accepted_answer_check;
alter table public.posts add constraint posts_accepted_answer_check check (accepted_comment_id is null or type = 'question');
create index if not exists posts_questions_idx on public.posts (question_category, created_at desc) where type = 'question' and status = 'active';
create index if not exists posts_question_title_trgm on public.posts using gin (lower(title) gin_trgm_ops) where type = 'question';

-- An accepted answer has to be a visible, top-level comment on the same question.
create or replace function app.guard_accepted_answer() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.accepted_comment_id is not null and new.accepted_comment_id is distinct from old.accepted_comment_id then
    if not exists (select 1 from public.comments c
                    where c.id = new.accepted_comment_id and c.post_id = new.id
                      and c.parent_id is null and c.status = 'visible') then
      raise exception 'only an answer to this question can be accepted' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists posts_accepted_answer on public.posts;
create trigger posts_accepted_answer before update of accepted_comment_id on public.posts
  for each row execute function app.guard_accepted_answer();

create table if not exists public.comment_likes (
  comment_id uuid not null references public.comments (id) on delete cascade,
  user_id    uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);
create index if not exists comment_likes_user_idx on public.comment_likes (user_id);
alter table public.comment_likes enable row level security;
drop policy if exists comment_likes_select on public.comment_likes;
create policy comment_likes_select on public.comment_likes for select using (app.uid() is not null or app.is_system());
drop policy if exists comment_likes_write on public.comment_likes;
create policy comment_likes_write on public.comment_likes for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid());
grant select, insert, delete on public.comment_likes to together_app;
