-- 0031_ads.sql
-- First-party advertising for FREE members.
--
-- Rules this migration enforces in the database, not only in the app:
--   * Ad-free plans (PREMIUM, legacy PLUS and MASTER) are never served an ad
--     and nothing they do is tracked. CLUB is bought for a club and does not
--     change the buyer's own plan, so it does not make a member ad-free.
--   * Ads appear only in the four public browsing placements below. There is
--     no placement for chats, sign-in, security or account screens.
--   * Every placement starts disabled. Nothing is shown until the owner turns
--     a placement on in TOGETHER ADMIN and an active campaign is running.
--   * Ads are first party: images must be served by TOGETHER itself (a path
--     starting with "/"), so showing an ad sends nothing to a third party.
--     Links open only when the member taps them.
--   * Statistics are aggregated per campaign, day and placement. The per-member
--     rows exist only for the frequency cap, are deleted with the account and
--     are pruned after 14 days.
--
-- Additive only: nothing existing is changed or deleted.

create table public.ad_placements (
  key         text primary key,
  label       text not null,
  enabled     boolean not null default false,
  -- Feed-like lists: one ad after every `spacing` regular items.
  spacing     integer not null default 6,
  updated_at  timestamptz not null default now(),
  constraint ad_placements_key_check check (key in ('feed', 'videos', 'friends', 'search')),
  constraint ad_placements_spacing_check check (spacing between 3 and 50)
);

insert into public.ad_placements (key, label, spacing) values
  ('feed', 'Home feed', 6),
  ('videos', 'Video browsing', 5),
  ('friends', 'Find Friends', 8),
  ('search', 'Search results', 8)
on conflict do nothing;

create table public.ad_campaigns (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  advertiser    text not null,
  headline      text not null,
  body          text not null default '',
  image_url     text,
  target_url    text not null,
  cta           text not null default 'Learn more',
  placements    text[] not null,
  starts_at     timestamptz not null,
  ends_at       timestamptz,
  status        text not null default 'draft',
  -- A test campaign is labelled "Test ad" in the app, for checking placements
  -- before a real advertiser exists. It must never be presented as a real ad.
  is_test       boolean not null default false,
  adults_only   boolean not null default true,
  daily_cap     integer not null default 3,
  priority      integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ad_campaigns_status_check check (status in ('draft', 'active', 'paused', 'ended')),
  constraint ad_campaigns_name_check check (char_length(name) between 3 and 80),
  constraint ad_campaigns_advertiser_check check (char_length(advertiser) between 2 and 60),
  constraint ad_campaigns_headline_check check (char_length(headline) between 3 and 80),
  constraint ad_campaigns_body_check check (char_length(body) <= 200),
  constraint ad_campaigns_cta_check check (char_length(cta) between 2 and 24),
  constraint ad_campaigns_target_check check (target_url ~ '^https://[^\s/$.?#][^\s]*$' and char_length(target_url) <= 500),
  constraint ad_campaigns_image_check check (image_url is null or (image_url ~ '^/[A-Za-z0-9/_.-]+$' and image_url !~ '\.\.' and char_length(image_url) <= 300)),
  constraint ad_campaigns_placements_check check (cardinality(placements) >= 1 and placements <@ array['feed', 'videos', 'friends', 'search']::text[]),
  constraint ad_campaigns_dates_check check (ends_at is null or ends_at > starts_at),
  constraint ad_campaigns_cap_check check (daily_cap between 1 and 50),
  constraint ad_campaigns_priority_check check (priority between -100 and 100)
);
create index ad_campaigns_running_idx on public.ad_campaigns (status, starts_at, ends_at);

create table public.ad_stats_daily (
  campaign_id  uuid not null references public.ad_campaigns (id) on delete cascade,
  day          date not null,
  placement    text not null,
  impressions  integer not null default 0,
  clicks       integer not null default 0,
  primary key (campaign_id, day, placement)
);

create table public.ad_user_daily (
  user_id      uuid not null references public.users (id) on delete cascade,
  campaign_id  uuid not null references public.ad_campaigns (id) on delete cascade,
  day          date not null,
  impressions  integer not null default 0,
  clicks       integer not null default 0,
  primary key (user_id, campaign_id, day)
);
create index ad_user_daily_day_idx on public.ad_user_daily (day);

do $$
declare t text;
begin
  foreach t in array array['ad_placements', 'ad_campaigns', 'ad_stats_daily', 'ad_user_daily'] loop
    execute format('alter table public.%I enable row level security', t);
    -- Only the functions below and the owner console write these tables.
    execute format('revoke insert, update, delete, truncate on public.%I from together_app', t);
  end loop;
end $$;

create policy ad_placements_read on public.ad_placements for select using (true);
create policy ad_campaigns_system on public.ad_campaigns for select using (app.is_system());
create policy ad_stats_daily_system on public.ad_stats_daily for select using (app.is_system());
create policy ad_user_daily_system on public.ad_user_daily for select using (app.is_system());

-- ─── Who sees ads ───────────────────────────────────────────────────────────
-- Only active FREE members. Returns null when the member is not eligible.
create or replace function app.ad_viewer(p_user uuid)
returns table (is_minor boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select (u.birth_date > current_date - interval '18 years')
    from public.users u
   where u.id = p_user and u.status = 'active' and u.plan = 'free'
$$;

-- ─── Serving ────────────────────────────────────────────────────────────────
-- Up to p_limit running campaigns for the signed-in member in one placement.
-- Empty for guests, ad-free plans, disabled placements and members who reached
-- a campaign's daily cap.
create or replace function app.ad_serve(p_placement text, p_limit integer)
returns table (id uuid, advertiser text, headline text, body text, image_url text, target_url text, cta text, is_test boolean, spacing integer)
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := app.uid(); v_minor boolean; v_spacing integer;
begin
  if v_user is null then return; end if;
  select v.is_minor into v_minor from app.ad_viewer(v_user) v;
  if not found then return; end if;
  select p.spacing into v_spacing from public.ad_placements p where p.key = p_placement and p.enabled;
  if not found then return; end if;
  return query
    select c.id, c.advertiser, c.headline, c.body, c.image_url, c.target_url, c.cta, c.is_test, v_spacing
      from public.ad_campaigns c
      left join public.ad_user_daily d on d.user_id = v_user and d.campaign_id = c.id and d.day = current_date
     where c.status = 'active'
       and p_placement = any (c.placements)
       and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now())
       and (not c.adults_only or not v_minor)
       and coalesce(d.impressions, 0) < c.daily_cap
     order by c.priority desc, random()
     limit greatest(0, least(coalesce(p_limit, 1), 3));
end;
$$;

-- ─── Tracking ───────────────────────────────────────────────────────────────
-- Counts one impression or click by the signed-in member. Returns true when it
-- was counted. Not counted: ad-free plans, campaigns that are not running in
-- that placement, impressions over the daily cap, a click without an
-- impression the same day, and more than one click per member, campaign and day.
create or replace function app.ad_track(p_campaign uuid, p_placement text, p_kind text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := app.uid(); v_minor boolean; v_cap integer; v_row public.ad_user_daily%rowtype;
begin
  if v_user is null then raise exception 'sign in' using errcode = 'TG401'; end if;
  if p_kind not in ('impression', 'click') then raise exception 'bad kind' using errcode = '22023'; end if;
  select v.is_minor into v_minor from app.ad_viewer(v_user) v;
  if not found then return false; end if;
  if not exists (select 1 from public.ad_placements p where p.key = p_placement and p.enabled) then return false; end if;
  select c.daily_cap into v_cap
    from public.ad_campaigns c
   where c.id = p_campaign and c.status = 'active' and p_placement = any (c.placements)
     and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now())
     and (not c.adults_only or not v_minor);
  if not found then return false; end if;

  insert into public.ad_user_daily (user_id, campaign_id, day) values (v_user, p_campaign, current_date)
  on conflict do nothing;
  select * into v_row from public.ad_user_daily
   where user_id = v_user and campaign_id = p_campaign and day = current_date for update;

  if p_kind = 'impression' then
    if v_row.impressions >= v_cap then return false; end if;
    update public.ad_user_daily set impressions = impressions + 1
     where user_id = v_user and campaign_id = p_campaign and day = current_date;
    insert into public.ad_stats_daily (campaign_id, day, placement, impressions) values (p_campaign, current_date, p_placement, 1)
    on conflict (campaign_id, day, placement) do update set impressions = public.ad_stats_daily.impressions + 1;
  else
    if v_row.impressions = 0 or v_row.clicks >= 1 then return false; end if;
    update public.ad_user_daily set clicks = clicks + 1
     where user_id = v_user and campaign_id = p_campaign and day = current_date;
    insert into public.ad_stats_daily (campaign_id, day, placement, clicks) values (p_campaign, current_date, p_placement, 1)
    on conflict (campaign_id, day, placement) do update set clicks = public.ad_stats_daily.clicks + 1;
  end if;

  -- Keep the per-member rows short-lived (only the cap needs them).
  if random() < 0.02 then
    delete from public.ad_user_daily where day < current_date - 14;
  end if;
  return true;
end;
$$;

-- Internal: it reveals a member's plan and age group, so only the two functions above call it.
revoke execute on function app.ad_viewer(uuid) from public, together_app;
grant execute on function app.ad_serve(text, integer) to together_app;
grant execute on function app.ad_track(uuid, text, text) to together_app;
