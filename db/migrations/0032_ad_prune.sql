-- Ads: delete per-member counts after 14 days on a schedule, not only by chance.
--
-- The privacy policy promises that the per-member, per-day ad counts (used only
-- for the daily cap and the "click after impression" rule) are deleted after
-- 14 days. ad_track prunes them at random; the daily maintenance job now calls
-- app.ad_prune() as well. The app role still cannot write these tables itself.

create or replace function app.ad_prune()
returns integer
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with gone as (delete from public.ad_user_daily where day < current_date - 14 returning 1)
  select count(*)::integer from gone;
$$;

revoke execute on function app.ad_prune() from public;
grant execute on function app.ad_prune() to together_app;
