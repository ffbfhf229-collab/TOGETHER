-- 0013 · Feed: "more like this", hidden topics, questions
--
-- feed_feedback gains two kinds the "For you" ranking uses:
--   more_like_this – boosts the post's creator and topic for a while
--   hide_category  – the member never gets this topic recommended (until undone)
-- posts gain the "question" type (a question with optional details).
-- Both check constraints are widened; every existing row stays valid.

alter table public.feed_feedback drop constraint feed_feedback_kind_check;
alter table public.feed_feedback add constraint feed_feedback_kind_check
  check (kind in ('not_interested', 'less_from_author', 'more_like_this', 'hide_category'));
create unique index feed_feedback_more_key on public.feed_feedback (user_id, post_id) where kind = 'more_like_this';
create unique index feed_feedback_topic_key on public.feed_feedback (user_id, category_id) where kind = 'hide_category';

alter table public.posts drop constraint posts_type_check;
alter table public.posts add constraint posts_type_check
  check (type in ('text', 'photo', 'video', 'question', 'teammates', 'football_team', 'event_participants', 'community_announcement', 'club_announcement'));
