-- 0030_premium_plan.sql
-- Plans: FREE, TOGETHER PREMIUM (per member) and TOGETHER CLUB (per club).
--
-- Additive only: nothing is deleted. Existing PLUS / MASTER subscriptions,
-- payments, Stripe customer and subscription ids stay as they are and keep
-- their entitlements until Stripe ends them; the app simply stops selling
-- those two tiers. New member subscriptions use plan 'premium'; CLUB rows are
-- unchanged.

-- ─── Plan values ────────────────────────────────────────────────────────────
alter table public.users drop constraint if exists users_plan_check;
alter table public.users add constraint users_plan_check check (plan in ('free', 'premium', 'plus', 'master'));

alter table public.subscriptions drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions add constraint subscriptions_plan_check check (plan in ('premium', 'plus', 'master', 'club'));

alter table public.coin_reward_rules drop constraint if exists coin_reward_rules_plan_check;
alter table public.coin_reward_rules add constraint coin_reward_rules_plan_check check (plan in ('premium', 'plus', 'master', 'club'));
insert into public.coin_reward_rules (plan, interval) values ('premium', 'month'), ('premium', 'year') on conflict do nothing;

-- Shop: the paid tier is PREMIUM. Items that needed PLUS or MASTER now need a
-- paid plan; legacy PLUS and MASTER members still count as paid (plan_rank).
alter table public.shop_items drop constraint if exists shop_items_plan_check;
update public.shop_items set plan_required = 'premium' where plan_required in ('plus', 'master');
alter table public.shop_items add constraint shop_items_plan_check check (plan_required in ('free', 'premium'));

create or replace function app.plan_rank(p_plan text) returns integer
language sql immutable as $$
  select case when p_plan in ('premium', 'plus', 'master') then 1 else 0 end
$$;

-- ─── Effective plan of a member ─────────────────────────────────────────────
-- PREMIUM wins over the legacy tiers. 'past_due' keeps access while Stripe
-- retries a failed renewal (Stripe then moves the subscription to 'canceled'
-- or 'unpaid', which ends it). An 'incomplete' subscription (first payment not
-- made) never grants anything. The CLUB plan is per club (app.refresh_club_plan,
-- unchanged) and never changes a member's own plan.
create or replace function app.refresh_user_plan(p_user uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_plan text;
begin
  select case
           when bool_or(plan = 'premium') then 'premium'
           when bool_or(plan = 'master') then 'master'
           when bool_or(plan = 'plus') then 'plus'
           else 'free'
         end
    into v_plan
    from public.subscriptions
   where user_id = p_user
     and plan in ('premium', 'plus', 'master')
     and status in ('active', 'trialing', 'past_due')
     and (current_period_end is null or current_period_end > now() - interval '3 days');
  v_plan := coalesce(v_plan, 'free');
  update public.users set plan = v_plan where id = p_user and plan is distinct from v_plan;
  return v_plan;
end;
$$;

-- ─── Payments: partial refunds ──────────────────────────────────────────────
alter table public.payments add column if not exists refunded_cents integer not null default 0;
alter table public.payments drop constraint if exists payments_refunded_check;
alter table public.payments add constraint payments_refunded_check check (refunded_cents >= 0);
create index if not exists payments_status_created_idx on public.payments (status, created_at desc);

-- ─── Webhook log ────────────────────────────────────────────────────────────
-- stripe_events keeps one row per processed event (idempotency key). The new
-- columns make it a readable log for the admin; failures are kept apart so a
-- retry by Stripe can still succeed and be recorded once.
alter table public.stripe_events add column if not exists object_id text;
alter table public.stripe_events add column if not exists livemode boolean;
alter table public.stripe_events add column if not exists outcome text not null default 'processed';
alter table public.stripe_events drop constraint if exists stripe_events_outcome_check;
alter table public.stripe_events add constraint stripe_events_outcome_check check (outcome in ('processed', 'ignored'));
create index if not exists stripe_events_processed_idx on public.stripe_events (processed_at desc);

create table if not exists public.stripe_event_failures (
  id              text primary key,
  type            text not null,
  object_id       text,
  error           text not null,
  attempts        integer not null default 1,
  first_failed_at timestamptz not null default now(),
  last_failed_at  timestamptz not null default now(),
  resolved_at     timestamptz
);
alter table public.stripe_event_failures enable row level security;
drop policy if exists stripe_event_failures_system on public.stripe_event_failures;
create policy stripe_event_failures_system on public.stripe_event_failures for all
  using (app.is_system()) with check (app.is_system());
