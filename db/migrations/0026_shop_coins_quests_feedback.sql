-- ════════════════════════════════════════════════════════════════════════════
-- TOGETHER · 0026 · Shop, TOGETHER Coins, Quests and the Feedback Center
--
-- Additive only: no existing table, column or row is changed or removed.
--
-- Coins are money-like, so the rule is enforced here and not only in the API:
-- the application role may READ wallets, the ledger, purchases and claims, but
-- it has no privilege to write them. Every coin movement goes through the
-- SECURITY DEFINER functions below, which check who is asking (app.uid() or a
-- verified server context), lock the wallet row and write one ledger entry
-- with a unique idempotency key. A repeated request, a repeated Stripe webhook
-- or two parallel clicks can therefore never move coins twice, and no API bug
-- can create coins.
-- ════════════════════════════════════════════════════════════════════════════

-- ─── Coins: wallet and append-only ledger ───────────────────────────────────

create table public.coin_wallets (
  user_id         uuid primary key references public.users (id) on delete cascade,
  balance         integer not null default 0,
  lifetime_earned bigint  not null default 0,
  lifetime_spent  bigint  not null default 0,
  updated_at      timestamptz not null default now(),
  constraint coin_wallets_balance_check check (balance >= 0)
);

create table public.coin_transactions (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references public.users (id) on delete cascade,
  amount          integer not null,
  balance_after   integer not null,
  kind            text not null,
  ref_type        text,
  ref_id          text,
  note            text not null default '',
  idempotency_key text not null,
  created_at      timestamptz not null default now(),
  constraint coin_transactions_amount_check check (amount <> 0),
  constraint coin_transactions_balance_check check (balance_after >= 0),
  constraint coin_transactions_note_length check (char_length(note) <= 200),
  constraint coin_transactions_kind_check check (kind in
    ('subscription_reward','reward_reversal','quest_reward','purchase','purchase_refund','team_adjustment'))
);
create unique index coin_transactions_key on public.coin_transactions (idempotency_key);
create index coin_transactions_user_idx on public.coin_transactions (user_id, id desc);
create index coin_transactions_kind_idx on public.coin_transactions (kind, created_at desc);

-- The ledger is history: rows are never edited, and only disappear together
-- with the account they belong to (GDPR erasure).
create or replace function app.guard_coin_ledger() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'the coin ledger is append-only' using errcode = '42501';
  end if;
  if exists (select 1 from public.users where id = old.user_id) then
    raise exception 'the coin ledger is append-only' using errcode = '42501';
  end if;
  return old;
end;
$$;
create trigger coin_transactions_guard before update or delete on public.coin_transactions
  for each row execute function app.guard_coin_ledger();

-- Coins per paid subscription period. The amounts are the owner's decision
-- (TOGETHER ADMIN → Coins economy), so they start at zero and switched off.
create table public.coin_reward_rules (
  plan       text not null,
  interval   text not null,
  coins      integer not null default 0,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (plan, interval),
  constraint coin_reward_rules_plan_check check (plan in ('plus','master','club')),
  constraint coin_reward_rules_interval_check check (interval in ('month','year')),
  constraint coin_reward_rules_coins_check check (coins between 0 and 1000000),
  constraint coin_reward_rules_enabled_check check (not enabled or coins > 0)
);
insert into public.coin_reward_rules (plan, interval) values
  ('plus','month'), ('plus','year'), ('master','month'), ('master','year'), ('club','month'), ('club','year');

create table public.coin_subscription_rewards (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references public.users (id) on delete cascade,
  stripe_subscription_id text not null,
  stripe_invoice_id      text not null unique,
  plan                   text not null,
  interval               text not null,
  period_start           timestamptz not null,
  period_end             timestamptz not null,
  coins                  integer not null,
  status                 text not null default 'granted',
  recovered              integer not null default 0,
  created_at             timestamptz not null default now(),
  reversed_at            timestamptz,
  constraint coin_subscription_rewards_coins_check check (coins > 0),
  constraint coin_subscription_rewards_period_check check (period_end > period_start),
  constraint coin_subscription_rewards_status_check check (status in ('granted','reversed'))
);
create index coin_subscription_rewards_sub_idx on public.coin_subscription_rewards (stripe_subscription_id, period_start desc);
create index coin_subscription_rewards_user_idx on public.coin_subscription_rewards (user_id, created_at desc);

-- The invoice and period a subscription payment belongs to. Needed to find the
-- payment again when Stripe reports a refund.
alter table public.payments add column if not exists stripe_charge_id text;

-- ─── Shop ───────────────────────────────────────────────────────────────────

-- Images the team uploads for cosmetics. A small, curated set that both the app
-- and the separate admin console need, so it lives in the database (and in its
-- backups) instead of depending on which storage driver each host uses.
create table public.shop_assets (
  id         uuid primary key default gen_random_uuid(),
  mime       text not null,
  width      integer not null,
  height     integer not null,
  animated   boolean not null default false,
  size_bytes integer not null,
  sha256     text not null,
  data       bytea not null,
  created_at timestamptz not null default now(),
  constraint shop_assets_mime_check check (mime = 'image/webp'),
  constraint shop_assets_size_check check (size_bytes between 1 and 4194304)
);
create unique index shop_assets_sha_key on public.shop_assets (sha256);

create table public.shop_collections (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  description text not null default '',
  kind        text not null default 'standard',
  starts_at   timestamptz,
  ends_at     timestamptz,
  status      text not null default 'draft',
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint shop_collections_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  constraint shop_collections_name_length check (char_length(name) between 2 and 60),
  constraint shop_collections_description_length check (char_length(description) <= 300),
  constraint shop_collections_kind_check check (kind in ('standard','seasonal','limited','exclusive')),
  constraint shop_collections_status_check check (status in ('draft','active','retired')),
  constraint shop_collections_window_check check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create trigger shop_collections_updated before update on public.shop_collections
  for each row execute function app.set_updated_at();

create table public.shop_items (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique,
  kind            text not null,
  name            text not null,
  description     text not null default '',
  rarity          text not null default 'common',
  price_coins     integer not null,
  plan_required   text not null default 'free',
  collection_id   uuid references public.shop_collections (id) on delete set null,
  -- {"preset": "tide", "colors": ["#…"]} rendered by src/components/cosmetics, or an uploaded image.
  design          jsonb not null default '{}',
  asset_id        uuid references public.shop_assets (id) on delete restrict,
  available_from  timestamptz,
  available_until timestamptz,
  stock_limit     integer,
  sold_count      integer not null default 0,
  featured        boolean not null default false,
  status          text not null default 'draft',
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint shop_items_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  constraint shop_items_kind_check check (kind in
    ('banner','animated_banner','avatar_frame','avatar_decoration','profile_background','profile_effect','nameplate')),
  constraint shop_items_name_length check (char_length(name) between 2 and 60),
  constraint shop_items_description_length check (char_length(description) <= 300),
  constraint shop_items_rarity_check check (rarity in ('common','rare','epic','legendary')),
  constraint shop_items_price_check check (price_coins between 0 and 1000000),
  constraint shop_items_plan_check check (plan_required in ('free','plus','master')),
  constraint shop_items_status_check check (status in ('draft','active','retired')),
  constraint shop_items_stock_check check (stock_limit is null or stock_limit between 1 and 1000000),
  constraint shop_items_sold_check check (sold_count >= 0),
  constraint shop_items_window_check check (available_until is null or available_from is null or available_until > available_from),
  constraint shop_items_design_check check (jsonb_typeof(design) = 'object' and (design ? 'preset' or asset_id is not null))
);
create index shop_items_active_idx on public.shop_items (status, kind, sort_order);
create index shop_items_collection_idx on public.shop_items (collection_id) where collection_id is not null;
create trigger shop_items_updated before update on public.shop_items
  for each row execute function app.set_updated_at();

create table public.shop_purchases (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.users (id) on delete cascade,
  item_id        uuid not null references public.shop_items (id) on delete restrict,
  price_paid     integer not null,
  created_at     timestamptz not null default now(),
  refunded_at    timestamptz,
  refund_reason  text,
  constraint shop_purchases_price_check check (price_paid >= 0)
);
-- A cosmetic can be owned once. This index is what makes a double click, a
-- retry or two open tabs harmless.
create unique index shop_purchases_owned_key on public.shop_purchases (user_id, item_id) where refunded_at is null;
create index shop_purchases_item_idx on public.shop_purchases (item_id, created_at desc);
create index shop_purchases_created_idx on public.shop_purchases (created_at desc);

-- What a member currently shows. There is no separate inventory: the owned
-- cosmetics are the purchases above, offered directly in profile customization.
create table public.profile_cosmetics (
  user_id       uuid primary key references public.users (id) on delete cascade,
  banner_id     uuid references public.shop_items (id) on delete set null,
  frame_id      uuid references public.shop_items (id) on delete set null,
  decoration_id uuid references public.shop_items (id) on delete set null,
  background_id uuid references public.shop_items (id) on delete set null,
  effect_id     uuid references public.shop_items (id) on delete set null,
  nameplate_id  uuid references public.shop_items (id) on delete set null,
  updated_at    timestamptz not null default now()
);
create trigger profile_cosmetics_updated before update on public.profile_cosmetics
  for each row execute function app.set_updated_at();

-- ─── Quests ─────────────────────────────────────────────────────────────────

create table public.quests (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,
  category     text not null,
  title        text not null,
  description  text not null default '',
  -- What is counted, always from real rows (see app.quest_metric).
  metric       text not null,
  target       integer not null,
  -- personal: your own progress. shared: everyone's progress together, and you took part.
  scope        text not null default 'personal',
  -- How often it can be claimed.
  cadence      text not null default 'once',
  reward_coins integer not null,
  starts_at    timestamptz,
  ends_at      timestamptz,
  status       text not null default 'draft',
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint quests_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  constraint quests_category_check check (category in ('daily','weekly','special','community','limited')),
  constraint quests_title_length check (char_length(title) between 3 and 80),
  constraint quests_description_length check (char_length(description) <= 300),
  constraint quests_metric_check check (metric in
    ('posts','comments','likes','follows','friends','people_messaged','communities_joined','community_posts',
     'clubs_joined','events_joined','team_posts','applications','profile_steps','feedback_useful')),
  constraint quests_target_check check (target between 1 and 1000000),
  constraint quests_scope_check check (scope in ('personal','shared')),
  constraint quests_cadence_check check (cadence in ('once','daily','weekly')),
  constraint quests_category_cadence_check check (
    (category <> 'daily' or cadence = 'daily') and (category <> 'weekly' or cadence = 'weekly')),
  constraint quests_limited_window_check check (category <> 'limited' or ends_at is not null),
  constraint quests_window_check check (ends_at is null or starts_at is null or ends_at > starts_at),
  constraint quests_profile_steps_check check (metric <> 'profile_steps' or (target <= 4 and scope = 'personal' and cadence = 'once')),
  constraint quests_reward_check check (reward_coins between 1 and 100000),
  constraint quests_status_check check (status in ('draft','active','retired'))
);
create index quests_active_idx on public.quests (status, category, sort_order);
create trigger quests_updated before update on public.quests
  for each row execute function app.set_updated_at();

create table public.quest_claims (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users (id) on delete cascade,
  quest_id   uuid not null references public.quests (id) on delete cascade,
  period_key text not null,
  coins      integer not null,
  created_at timestamptz not null default now(),
  constraint quest_claims_once unique (user_id, quest_id, period_key)
);
create index quest_claims_quest_idx on public.quest_claims (quest_id, created_at desc);

-- ─── Feedback Center ────────────────────────────────────────────────────────

create table public.feedback_submissions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references public.users (id) on delete cascade,
  category      text not null,
  title         text,
  description   text not null,
  page          text not null default '',
  user_agent    text not null default '',
  status        text not null default 'received',
  -- The team marked it as a verified, useful contribution (counts for feedback quests).
  useful_at     timestamptz,
  -- Hidden by moderation: not shown in team overviews as regular feedback.
  moderated_at  timestamptz,
  moderation_note text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint feedback_category_check check (category in ('bug','feature','ui','general','other')),
  constraint feedback_title_length check (title is null or char_length(title) between 3 and 120),
  constraint feedback_description_length check (char_length(description) between 10 and 4000),
  constraint feedback_status_check check (status in ('received','under_review','planned','in_progress','completed','declined'))
);
create index feedback_user_idx on public.feedback_submissions (user_id, created_at desc);
create index feedback_status_idx on public.feedback_submissions (status, created_at desc);
create index feedback_useful_idx on public.feedback_submissions (user_id, useful_at) where useful_at is not null;
create trigger feedback_updated before update on public.feedback_submissions
  for each row execute function app.set_updated_at();

-- Optional screenshot, re-encoded on upload (no metadata, no original file).
-- Only its author and the team can ever read it.
create table public.feedback_screenshots (
  feedback_id uuid primary key references public.feedback_submissions (id) on delete cascade,
  mime        text not null,
  width       integer not null,
  height      integer not null,
  size_bytes  integer not null,
  data        bytea not null,
  constraint feedback_screenshots_mime_check check (mime = 'image/webp'),
  constraint feedback_screenshots_size_check check (size_bytes between 1 and 4194304)
);

create table public.feedback_events (
  id          bigint generated always as identity primary key,
  feedback_id uuid not null references public.feedback_submissions (id) on delete cascade,
  kind        text not null,
  from_status text,
  to_status   text,
  message     text not null default '',
  -- Internal team notes are never sent to the member.
  internal    boolean not null default false,
  created_at  timestamptz not null default now(),
  constraint feedback_events_kind_check check (kind in ('submitted','status','reply','note','useful','moderated','restored')),
  constraint feedback_events_message_length check (char_length(message) <= 2000)
);
create index feedback_events_feedback_idx on public.feedback_events (feedback_id, id);

-- ─── Privileges and Row Level Security ──────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array[
    'coin_wallets','coin_transactions','coin_reward_rules','coin_subscription_rewards',
    'shop_assets','shop_collections','shop_items','shop_purchases','profile_cosmetics',
    'quests','quest_claims','feedback_submissions','feedback_screenshots','feedback_events'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    -- Default privileges hand the app role full DML on new tables; take it back
    -- for everything that only database functions or the admin console may write.
    if t not in ('feedback_submissions','feedback_screenshots','feedback_events') then
      execute format('revoke insert, update, delete, truncate on public.%I from together_app', t);
    end if;
  end loop;
end $$;

create policy coin_wallets_own on public.coin_wallets for select
  using (user_id = app.uid() or app.is_system());
create policy coin_transactions_own on public.coin_transactions for select
  using (user_id = app.uid() or app.is_system());
create policy coin_reward_rules_read on public.coin_reward_rules for select using (true);
create policy coin_subscription_rewards_own on public.coin_subscription_rewards for select
  using (user_id = app.uid() or app.is_system());

create policy shop_assets_read on public.shop_assets for select using (true);
create policy shop_collections_read on public.shop_collections for select
  using (status <> 'draft' or app.is_system());
-- Retired items stay readable: members who own one keep wearing it.
create policy shop_items_read on public.shop_items for select
  using (status <> 'draft' or app.is_system());
create policy shop_purchases_own on public.shop_purchases for select
  using (user_id = app.uid() or app.is_system());
create policy profile_cosmetics_read on public.profile_cosmetics for select
  using (app.uid() is not null or app.is_system());

create policy quests_read on public.quests for select
  using (status <> 'draft' or app.is_system());
create policy quest_claims_own on public.quest_claims for select
  using (user_id = app.uid() or app.is_system());

create policy feedback_select on public.feedback_submissions for select
  using (user_id = app.uid() or app.is_system());
create policy feedback_insert on public.feedback_submissions for insert
  with check (user_id = app.uid() and status = 'received' and useful_at is null and moderated_at is null);
create policy feedback_screenshots_select on public.feedback_screenshots for select
  using (app.is_system() or exists (select 1 from public.feedback_submissions f where f.id = feedback_id and f.user_id = app.uid()));
create policy feedback_screenshots_insert on public.feedback_screenshots for insert
  with check (exists (select 1 from public.feedback_submissions f where f.id = feedback_id and f.user_id = app.uid()));
create policy feedback_events_select on public.feedback_events for select
  using (app.is_system() or (not internal and exists (select 1 from public.feedback_submissions f where f.id = feedback_id and f.user_id = app.uid())));
create policy feedback_events_insert on public.feedback_events for insert
  with check (kind = 'submitted' and not internal
              and exists (select 1 from public.feedback_submissions f where f.id = feedback_id and f.user_id = app.uid()));

-- ─── Coin movements ─────────────────────────────────────────────────────────
-- Error codes used by these functions (mapped to messages in src/server/shop.ts):
--   TG401 not signed in        TG402 not enough coins     TG403 not eligible
--   TG404 not found            TG409 already done         TG410 not available
--   TG412 price changed        TG425 quest not complete

-- The one place that changes a balance. Not callable by the application role.
create or replace function app.coin_post(
  p_user uuid, p_amount integer, p_kind text, p_ref_type text, p_ref_id text, p_key text, p_note text default '')
returns integer
language plpgsql set search_path = public, pg_temp as $$
declare v_balance integer;
begin
  insert into public.coin_wallets (user_id) values (p_user) on conflict (user_id) do nothing;
  select balance into v_balance from public.coin_wallets where user_id = p_user for update;
  -- Same key = same movement: report the balance and change nothing.
  if exists (select 1 from public.coin_transactions where idempotency_key = p_key) then
    return v_balance;
  end if;
  if v_balance + p_amount < 0 then
    raise exception 'not enough coins' using errcode = 'TG402';
  end if;
  v_balance := v_balance + p_amount;
  insert into public.coin_transactions (user_id, amount, balance_after, kind, ref_type, ref_id, note, idempotency_key)
  values (p_user, p_amount, v_balance, p_kind, p_ref_type, p_ref_id, left(coalesce(p_note, ''), 200), p_key);
  update public.coin_wallets
     set balance = v_balance,
         lifetime_earned = lifetime_earned + case when p_amount > 0 and p_kind <> 'purchase_refund' then p_amount else 0 end,
         lifetime_spent = greatest(0, lifetime_spent + case when p_kind = 'purchase' then -p_amount when p_kind = 'purchase_refund' then -p_amount else 0 end),
         updated_at = now()
   where user_id = p_user;
  return v_balance;
end;
$$;
revoke all on function app.coin_post(uuid, integer, text, text, text, text, text) from public, together_app;

create or replace function app.plan_rank(p_plan text) returns integer
language sql immutable as $$
  select case p_plan when 'master' then 2 when 'plus' then 1 else 0 end
$$;

-- Buys one cosmetic for the signed-in member.
create or replace function app.shop_purchase(p_item uuid, p_expected_price integer)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := app.uid();
  v_plan text;
  v_item public.shop_items%rowtype;
  v_purchase uuid;
  v_balance integer;
begin
  if v_user is null then raise exception 'sign in' using errcode = 'TG401'; end if;
  select plan into v_plan from public.users where id = v_user and status = 'active';
  if v_plan is null then raise exception 'account not active' using errcode = 'TG403'; end if;
  -- Serialises purchases of one member, so the balance check below cannot race.
  insert into public.coin_wallets (user_id) values (v_user) on conflict (user_id) do nothing;
  perform 1 from public.coin_wallets where user_id = v_user for update;

  select * into v_item from public.shop_items where id = p_item and status <> 'draft' for update;
  if not found then raise exception 'item not found' using errcode = 'TG404'; end if;
  if exists (select 1 from public.shop_purchases where user_id = v_user and item_id = p_item and refunded_at is null) then
    raise exception 'already owned' using errcode = 'TG409';
  end if;
  if v_item.status <> 'active'
     or (v_item.available_from is not null and v_item.available_from > now())
     or (v_item.available_until is not null and v_item.available_until <= now())
     or exists (select 1 from public.shop_collections c
                 where c.id = v_item.collection_id
                   and (c.status <> 'active' or c.starts_at > now() or c.ends_at <= now()))
     or (v_item.stock_limit is not null and v_item.sold_count >= v_item.stock_limit) then
    raise exception 'not available' using errcode = 'TG410';
  end if;
  if app.plan_rank(v_plan) < app.plan_rank(v_item.plan_required) then
    raise exception 'plan required' using errcode = 'TG403';
  end if;
  if v_item.price_coins <> p_expected_price then
    raise exception 'price changed' using errcode = 'TG412';
  end if;

  insert into public.shop_purchases (user_id, item_id, price_paid) values (v_user, p_item, v_item.price_coins) returning id into v_purchase;
  if v_item.price_coins > 0 then
    v_balance := app.coin_post(v_user, -v_item.price_coins, 'purchase', 'shop_item', p_item::text, 'purchase:' || v_purchase, v_item.name);
  else
    select balance into v_balance from public.coin_wallets where user_id = v_user;
  end if;
  update public.shop_items set sold_count = sold_count + 1 where id = p_item;
  return jsonb_build_object('purchaseId', v_purchase, 'balance', v_balance);
end;
$$;

-- Shows or removes an owned cosmetic. p_item null clears the slot.
create or replace function app.cosmetic_apply(p_slot text, p_item uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := app.uid(); v_kind text;
begin
  if v_user is null then raise exception 'sign in' using errcode = 'TG401'; end if;
  if p_slot not in ('banner','frame','decoration','background','effect','nameplate') then
    raise exception 'unknown slot' using errcode = 'TG404';
  end if;
  if p_item is not null then
    select i.kind into v_kind
      from public.shop_purchases p join public.shop_items i on i.id = p.item_id
     where p.user_id = v_user and p.item_id = p_item and p.refunded_at is null;
    if v_kind is null then raise exception 'not owned' using errcode = 'TG403'; end if;
    if p_slot <> (case v_kind when 'banner' then 'banner' when 'animated_banner' then 'banner' when 'avatar_frame' then 'frame'
                             when 'avatar_decoration' then 'decoration' when 'profile_background' then 'background'
                             when 'profile_effect' then 'effect' else 'nameplate' end) then
      raise exception 'wrong slot' using errcode = 'TG404';
    end if;
  end if;
  insert into public.profile_cosmetics (user_id) values (v_user) on conflict (user_id) do nothing;
  execute format('update public.profile_cosmetics set %I = $1 where user_id = $2', p_slot || '_id') using p_item, v_user;
end;
$$;

-- ─── Quest progress, always counted from what really happened ───────────────

-- p_user null counts everyone (shared quests).
create or replace function app.quest_metric(p_metric text, p_user uuid, p_from timestamptz, p_to timestamptz)
returns integer
language plpgsql stable set search_path = public, pg_temp as $$
declare v integer := 0;
begin
  case p_metric
    when 'posts' then
      select count(*) into v from public.posts
       where (p_user is null or author_id = p_user) and status <> 'removed' and created_at >= p_from and created_at < p_to;
    when 'team_posts' then
      select count(*) into v from public.posts
       where (p_user is null or author_id = p_user) and status <> 'removed' and type in ('teammates','football_team','event_participants')
         and created_at >= p_from and created_at < p_to;
    when 'community_posts' then
      select count(*) into v from public.posts
       where (p_user is null or author_id = p_user) and status <> 'removed' and community_id is not null
         and created_at >= p_from and created_at < p_to;
    when 'comments' then
      -- Different posts by other people: replying ten times to one post counts once.
      select count(distinct (c.author_id, c.post_id)) into v
        from public.comments c join public.posts p on p.id = c.post_id
       where (p_user is null or c.author_id = p_user) and p.author_id <> c.author_id and c.status = 'visible'
         and c.created_at >= p_from and c.created_at < p_to;
    when 'likes' then
      select count(*) into v from public.likes l join public.posts p on p.id = l.post_id
       where (p_user is null or l.user_id = p_user) and p.author_id <> l.user_id
         and l.created_at >= p_from and l.created_at < p_to;
    when 'follows' then
      select count(*) into v from public.follows
       where (p_user is null or follower_id = p_user) and created_at >= p_from and created_at < p_to;
    when 'friends' then
      select count(*) into v from public.friendships
       where (p_user is null or p_user in (user_a, user_b)) and created_at >= p_from and created_at < p_to;
    when 'people_messaged' then
      select count(distinct (sender_id, conversation_id)) into v from public.messages
       where sender_id is not null and (p_user is null or sender_id = p_user) and kind <> 'system' and status = 'visible'
         and created_at >= p_from and created_at < p_to;
    when 'communities_joined' then
      select count(*) into v from public.community_members
       where (p_user is null or user_id = p_user) and status = 'active' and joined_at >= p_from and joined_at < p_to;
    when 'clubs_joined' then
      select count(*) into v from public.club_members
       where (p_user is null or user_id = p_user) and status = 'active' and joined_at >= p_from and joined_at < p_to;
    when 'events_joined' then
      select count(*) into v from public.event_participants
       where (p_user is null or user_id = p_user) and status = 'registered' and created_at >= p_from and created_at < p_to;
    when 'applications' then
      select count(*) into v from public.post_applications
       where (p_user is null or applicant_id = p_user) and status <> 'withdrawn' and created_at >= p_from and created_at < p_to;
    when 'feedback_useful' then
      select count(*) into v from public.feedback_submissions
       where (p_user is null or user_id = p_user) and useful_at >= p_from and useful_at < p_to and moderated_at is null;
    when 'profile_steps' then
      select (pr.avatar_id is not null)::int + (char_length(btrim(pr.bio)) >= 20)::int + (cardinality(pr.languages) > 0)::int
             + ((select count(*) from public.user_interests ui where ui.user_id = pr.user_id) >= 3)::int
        into v from public.profiles pr where pr.user_id = p_user;
    else v := 0;
  end case;
  return coalesce(v, 0);
end;
$$;
revoke all on function app.quest_metric(text, uuid, timestamptz, timestamptz) from public, together_app;

-- The window a quest counts right now, and the key under which it is claimed. Days and weeks are UTC.
create or replace function app.quest_window(p_cadence text, p_starts timestamptz, p_ends timestamptz,
                                            out w_from timestamptz, out w_to timestamptz, out w_key text)
language plpgsql stable as $$
declare v_day timestamp := date_trunc('day', now() at time zone 'utc'); v_week timestamp := date_trunc('week', now() at time zone 'utc');
begin
  if p_cadence = 'daily' then
    w_from := v_day at time zone 'utc'; w_to := (v_day + interval '1 day') at time zone 'utc'; w_key := to_char(v_day, 'YYYY-MM-DD');
  elsif p_cadence = 'weekly' then
    w_from := v_week at time zone 'utc'; w_to := (v_week + interval '7 days') at time zone 'utc'; w_key := to_char(v_week, 'IYYY"-W"IW');
  else
    w_from := '-infinity'; w_to := 'infinity'; w_key := 'once';
  end if;
  w_from := greatest(w_from, coalesce(p_starts, '-infinity'::timestamptz));
  w_to := least(w_to, coalesce(p_ends, 'infinity'::timestamptz));
end;
$$;

-- The signed-in member's quest list with live progress.
create or replace function app.my_quests()
returns table (id uuid, slug text, category text, title text, description text, metric text, target integer, scope text, cadence text,
               reward_coins integer, starts_at timestamptz, ends_at timestamptz, resets_at timestamptz, sort_order integer,
               progress integer, contributed boolean, claimed_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_user uuid := app.uid();
begin
  if v_user is null then raise exception 'sign in' using errcode = 'TG401'; end if;
  return query
  select q.id, q.slug, q.category, q.title, q.description, q.metric, q.target, q.scope, q.cadence, q.reward_coins, q.starts_at, q.ends_at,
         case when w.w_to = 'infinity' then null else w.w_to end, q.sort_order,
         m.mine_or_all, case when q.scope = 'shared' then app.quest_metric(q.metric, v_user, w.w_from, w.w_to) > 0 else true end, c.created_at
    from public.quests q
    cross join lateral app.quest_window(q.cadence, q.starts_at, q.ends_at) w
    cross join lateral (select app.quest_metric(q.metric, case when q.scope = 'shared' then null else v_user end, w.w_from, w.w_to) as mine_or_all) m
    left join public.quest_claims c on c.quest_id = q.id and c.user_id = v_user and c.period_key = w.w_key
   where q.status = 'active'
     and (q.starts_at is null or q.starts_at <= now())
     and (q.ends_at is null or q.ends_at > now())
   order by q.sort_order, q.created_at;
end;
$$;

-- Pays a finished quest once per period.
create or replace function app.quest_claim(p_quest uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := app.uid();
  v_q public.quests%rowtype;
  v_from timestamptz; v_to timestamptz; v_key text;
  v_claim uuid; v_balance integer;
begin
  if v_user is null then raise exception 'sign in' using errcode = 'TG401'; end if;
  if not exists (select 1 from public.users where id = v_user and status = 'active') then
    raise exception 'account not active' using errcode = 'TG403';
  end if;
  select * into v_q from public.quests where id = p_quest and status = 'active' for share;
  if not found then raise exception 'quest not found' using errcode = 'TG404'; end if;
  if (v_q.starts_at is not null and v_q.starts_at > now()) or (v_q.ends_at is not null and v_q.ends_at <= now()) then
    raise exception 'quest not available' using errcode = 'TG410';
  end if;
  select w_from, w_to, w_key into v_from, v_to, v_key from app.quest_window(v_q.cadence, v_q.starts_at, v_q.ends_at);
  if app.quest_metric(v_q.metric, case when v_q.scope = 'shared' then null else v_user end, v_from, v_to) < v_q.target
     or (v_q.scope = 'shared' and app.quest_metric(v_q.metric, v_user, v_from, v_to) < 1) then
    raise exception 'quest not complete' using errcode = 'TG425';
  end if;
  insert into public.quest_claims (user_id, quest_id, period_key, coins)
  values (v_user, p_quest, v_key, v_q.reward_coins)
  on conflict on constraint quest_claims_once do nothing returning id into v_claim;
  if v_claim is null then raise exception 'already claimed' using errcode = 'TG409'; end if;
  v_balance := app.coin_post(v_user, v_q.reward_coins, 'quest_reward', 'quest', p_quest::text, 'quest:' || v_claim, v_q.title);
  return jsonb_build_object('coins', v_q.reward_coins, 'balance', v_balance);
end;
$$;

-- ─── Coins for paid subscription periods (Stripe webhook only) ──────────────

-- Grants at most the plan's configured coins per subscription and billing
-- period. An upgrade inside a period tops up the difference; the same invoice
-- or the same period never pays twice.
create or replace function app.grant_subscription_coins(
  p_user uuid, p_subscription text, p_invoice text, p_plan text, p_interval text,
  p_period_start timestamptz, p_period_end timestamptz)
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_rule integer; v_already integer; v_grant integer; v_id uuid;
begin
  if not app.is_system() then raise exception 'server only' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('coin-sub:' || p_subscription, 0));
  if exists (select 1 from public.coin_subscription_rewards where stripe_invoice_id = p_invoice) then return 0; end if;
  select coins into v_rule from public.coin_reward_rules where plan = p_plan and interval = p_interval and enabled;
  if v_rule is null or v_rule <= 0 then return 0; end if;
  select coalesce(sum(coins), 0) into v_already from public.coin_subscription_rewards
   where stripe_subscription_id = p_subscription and status = 'granted'
     and period_start <= p_period_start and period_end > p_period_start;
  v_grant := v_rule - v_already;
  if v_grant <= 0 then return 0; end if;
  insert into public.coin_subscription_rewards (user_id, stripe_subscription_id, stripe_invoice_id, plan, interval, period_start, period_end, coins)
  values (p_user, p_subscription, p_invoice, p_plan, p_interval, p_period_start, p_period_end, v_grant)
  returning id into v_id;
  perform app.coin_post(p_user, v_grant, 'subscription_reward', 'subscription', p_plan, 'subscription:' || p_invoice, initcap(p_plan) || ' reward');
  return v_grant;
end;
$$;

-- A refunded payment takes its reward back, but never below zero and never
-- touching anything the member already bought. Cancelling keeps earned coins.
create or replace function app.reverse_subscription_coins(p_invoice text)
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_r public.coin_subscription_rewards%rowtype; v_take integer;
begin
  if not app.is_system() then raise exception 'server only' using errcode = '42501'; end if;
  select * into v_r from public.coin_subscription_rewards where stripe_invoice_id = p_invoice and status = 'granted' for update;
  if not found then return 0; end if;
  select least(balance, v_r.coins) into v_take from public.coin_wallets where user_id = v_r.user_id for update;
  if coalesce(v_take, 0) > 0 then
    perform app.coin_post(v_r.user_id, -v_take, 'reward_reversal', 'subscription', v_r.plan, 'subscription-reversal:' || p_invoice, 'Payment refunded');
  end if;
  update public.coin_subscription_rewards set status = 'reversed', recovered = coalesce(v_take, 0), reversed_at = now() where id = v_r.id;
  return coalesce(v_take, 0);
end;
$$;

-- ─── Indexes for the live quest counters ────────────────────────────────────

create index if not exists comments_author_created_idx on public.comments (author_id, created_at desc);
create index if not exists likes_user_created_idx on public.likes (user_id, created_at desc);
create index if not exists post_applications_applicant_created_idx on public.post_applications (applicant_id, created_at desc);

-- ─── Starting catalogue ─────────────────────────────────────────────────────
-- Real, purchasable items drawn by the app itself. Names, prices, availability
-- and eligibility are all editable in TOGETHER ADMIN → Shop.

insert into public.shop_collections (slug, name, description, kind, status, starts_at, ends_at, sort_order) values
  ('essentials', 'Essentials', 'Quiet pieces that go with everything.', 'standard', 'active', null, null, 10),
  ('outdoors',   'Outdoors',   'Contour lines, tides and night skies.', 'standard', 'active', null, null, 20),
  ('first-light','First Light','The launch collection. It leaves the shop for good when the timer ends.', 'limited', 'active', now(), date_trunc('day', now()) + interval '60 days', 5),
  ('plus-studio','Plus & Master Studio','Made for members with a plan.', 'exclusive', 'active', null, null, 30);

insert into public.shop_items (slug, kind, name, description, rarity, price_coins, plan_required, collection_id, design, featured, status, sort_order)
select v.slug, v.kind, v.name, v.description, v.rarity, v.price, v.plan, c.id, v.design::jsonb, v.featured, 'active', v.sort
  from (values
  -- Banners
  ('contour',       'banner', 'Contour',       'Topographic lines, like a map of somewhere you want to go.', 'common', 120, 'free', 'outdoors', '{"preset":"contour","colors":["#16302b","#3f7a5f","#d9e6cf"]}', false, 10),
  ('halftone-sun',  'banner', 'Halftone Sun',  'A printed sunrise made of dots.', 'common', 140, 'free', 'essentials', '{"preset":"halftone","colors":["#ffd166","#ff6a1a","#7a1f1f"]}', false, 20),
  ('paper-hills',   'banner', 'Paper Hills',   'Layered paper landscape in late afternoon light.', 'rare', 320, 'free', 'outdoors', '{"preset":"hills","colors":["#f6c9a0","#e0855a","#9c4a3c","#3d2430"]}', true, 30),
  ('night-windows', 'banner', 'Night Windows', 'A city block where somebody is always still awake.', 'rare', 360, 'free', 'essentials', '{"preset":"windows","colors":["#11162b","#232c52","#ffcf70"]}', false, 40),
  -- Animated banners
  ('slow-tide',     'animated_banner', 'Slow Tide',     'Waves that never hurry.', 'epic', 780, 'free', 'outdoors', '{"preset":"tide","colors":["#0c3b4a","#14738a","#6ec6c4","#e9f5ee"]}', true, 50),
  ('signal',        'animated_banner', 'Signal',        'Rings that keep spreading outwards.', 'epic', 820, 'free', 'first-light', '{"preset":"signal","colors":["#1b1310","#ff6a1a","#ffd9b8"]}', true, 60),
  ('northern-drift','animated_banner', 'Northern Drift','Polar light moving behind a dark ridge.', 'legendary', 1500, 'master', 'plus-studio', '{"preset":"aurora","colors":["#071a24","#1fa37a","#7de2c3","#5b6ee1"]}', false, 70),
  -- Avatar frames
  ('double-line',   'avatar_frame', 'Double Line',   'Two clean rings.', 'common', 90, 'free', 'essentials', '{"preset":"double","colors":["#ff6a1a","#ffd0ad"]}', false, 110),
  ('stitched',      'avatar_frame', 'Stitched',      'Hand-sewn edge.', 'common', 110, 'free', 'essentials', '{"preset":"stitch","colors":["#2f6f8f","#bfe0ea"]}', false, 120),
  ('petal',         'avatar_frame', 'Petal',         'Twelve soft petals around your picture.', 'rare', 300, 'free', 'essentials', '{"preset":"petal","colors":["#f2a7b8","#d9577a"]}', true, 130),
  ('orbit',         'avatar_frame', 'Orbit',         'A dashed ring that turns slowly.', 'rare', 380, 'free', 'first-light', '{"preset":"orbit","colors":["#ffb03a","#ff6a1a"]}', false, 140),
  ('spectrum',      'avatar_frame', 'Spectrum',      'Every colour, once around.', 'epic', 760, 'plus', 'plus-studio', '{"preset":"spectrum","colors":["#ff5f57","#ffbd2e","#37c871","#2f9bff","#c05bff"]}', false, 150),
  -- Avatar decorations
  ('headphones',    'avatar_decoration', 'Headphones',  'For people who always have a song on.', 'common', 160, 'free', 'essentials', '{"preset":"headphones","colors":["#23262d","#ff6a1a"]}', false, 210),
  ('cat-ears',      'avatar_decoration', 'Cat Ears',    'They twitch now and then.', 'rare', 340, 'free', 'essentials', '{"preset":"ears","colors":["#3a2f36","#f2a7b8"]}', true, 220),
  ('sprout',        'avatar_decoration', 'Sprout',      'Something small is growing.', 'common', 150, 'free', 'outdoors', '{"preset":"sprout","colors":["#2f8f4e","#8ed081"]}', false, 230),
  ('comet',         'avatar_decoration', 'Comet',       'One bright point that keeps circling you.', 'epic', 720, 'free', 'first-light', '{"preset":"comet","colors":["#ffd27a","#ff6a1a"]}', false, 240),
  ('paper-crown',   'avatar_decoration', 'Paper Crown', 'Folded, not gilded.', 'epic', 700, 'plus', 'plus-studio', '{"preset":"crown","colors":["#ffcf4a","#e0912a"]}', false, 250),
  -- Profile backgrounds
  ('dot-paper',     'profile_background', 'Dot Paper',     'A clean page from a good notebook.', 'common', 100, 'free', 'essentials', '{"preset":"dots","colors":["#9aa3ad"]}', false, 310),
  ('blueprint',     'profile_background', 'Blueprint',     'Fine grid lines on deep blue.', 'rare', 290, 'free', 'essentials', '{"preset":"blueprint","colors":["#1d4e89","#9cc4ee"]}', false, 320),
  ('clear-night',   'profile_background', 'Clear Night',   'Far from the city, all the stars.', 'epic', 680, 'free', 'outdoors', '{"preset":"stars","colors":["#0b1026","#263266","#f7f3dc"]}', false, 330),
  ('warm-room',     'profile_background', 'Warm Room',     'Soft lamp light in both corners.', 'epic', 740, 'plus', 'plus-studio', '{"preset":"glow","colors":["#ffb47a","#f2748a"]}', false, 340),
  -- Profile effects
  ('fireflies',     'profile_effect', 'Fireflies',     'A few small lights wander across your profile.', 'rare', 420, 'free', 'outdoors', '{"preset":"fireflies","colors":["#ffd56b","#ffefb0"]}', false, 410),
  ('first-snow',    'profile_effect', 'First Snow',    'Slow, quiet flakes.', 'rare', 420, 'free', 'first-light', '{"preset":"snow","colors":["#ffffff","#cfe3f5"]}', true, 420),
  ('paper-confetti','profile_effect', 'Paper Confetti','A gentle celebration that never ends.', 'epic', 800, 'master', 'plus-studio', '{"preset":"confetti","colors":["#ff6a1a","#ffcf4a","#37c871","#2f9bff","#e0567f"]}', false, 430),
  -- Nameplates
  ('marker',        'nameplate', 'Marker',        'Your name, highlighted by hand.', 'common', 80, 'free', 'essentials', '{"preset":"marker","colors":["#ffd84d"]}', false, 510),
  ('ribbon',        'nameplate', 'Ribbon',        'A folded ribbon behind your name.', 'rare', 260, 'free', 'essentials', '{"preset":"ribbon","colors":["#1f7a6c","#145347"]}', false, 520),
  ('ember',         'nameplate', 'Ember',         'A warm glow that breathes.', 'epic', 640, 'free', 'first-light', '{"preset":"ember","colors":["#ff6a1a","#7a1f0f"]}', false, 530),
  ('woven',         'nameplate', 'Woven',         'Fabric texture for a quiet profile.', 'rare', 280, 'plus', 'plus-studio', '{"preset":"woven","colors":["#34495e","#8fa6bd"]}', false, 540)
  ) as v(slug, kind, name, description, rarity, price, plan, collection, design, featured, sort)
  join public.shop_collections c on c.slug = v.collection;

insert into public.quests (slug, category, title, description, metric, target, scope, cadence, reward_coins, status, sort_order) values
  ('daily-reply',     'daily',     'Join two conversations',   'Comment on two different posts by other members.', 'comments', 2, 'personal', 'daily', 20, 'active', 10),
  ('daily-like',      'daily',     'Show some appreciation',   'Like three posts you enjoyed.', 'likes', 3, 'personal', 'daily', 10, 'active', 20),
  ('daily-message',   'daily',     'Stay in touch',            'Send a message in one conversation.', 'people_messaged', 1, 'personal', 'daily', 10, 'active', 30),
  ('weekly-post',     'weekly',    'Share something',          'Publish two posts this week.', 'posts', 2, 'personal', 'weekly', 60, 'active', 110),
  ('weekly-group',    'weekly',    'Be part of a community',   'Post in one of your communities.', 'community_posts', 1, 'personal', 'weekly', 60, 'active', 120),
  ('weekly-event',    'weekly',    'Go somewhere',             'Sign up for an event.', 'events_joined', 1, 'personal', 'weekly', 80, 'active', 130),
  ('profile-ready',   'special',   'Introduce yourself',       'Add a picture, a short bio, a language and three interests.', 'profile_steps', 4, 'personal', 'once', 150, 'active', 210),
  ('first-friend',    'special',   'Make your first friend',   'Become friends with one member.', 'friends', 1, 'personal', 'once', 100, 'active', 220),
  ('first-community', 'special',   'Find your people',         'Join a community that fits you.', 'communities_joined', 1, 'personal', 'once', 80, 'active', 230),
  ('useful-feedback', 'special',   'Help us improve',          'Send feedback the team marks as useful. Submitting alone does not count.', 'feedback_useful', 1, 'personal', 'once', 200, 'active', 240),
  ('together-week',   'community', 'A busy week, together',    'All members together publish 50 posts this week. Write at least one yourself.', 'posts', 50, 'shared', 'weekly', 70, 'active', 310);
