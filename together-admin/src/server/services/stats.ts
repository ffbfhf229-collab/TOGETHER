import "server-only";
import type { PendingQuery, Row } from "postgres";
import { sql } from "../db";
import type { Range } from "./range";
import { bucketKey } from "./finance";
import { financeSummary, subscriptions, transactions } from "./stripe";
import { quickStatus } from "./health";

/**
 * Every number here is counted from the database or read from Stripe at request
 * time. Nothing is estimated or extrapolated; a value that cannot be measured is
 * returned as null and shown as "not available".
 */

type Series = { key: string; value: number }[];

/** Rows created per calendar day (in the admin time zone) over the range. `source` must select one timestamptz column named `at`. */
async function daily(range: Range, source: PendingQuery<Row[]>): Promise<Series> {
  const s = sql();
  const rows = await s<{ key: string; value: number }[]>`
    with days as (
      select d::date as day from generate_series(
        (${range.start}::timestamptz at time zone ${range.tz})::date,
        ((${range.end}::timestamptz - interval '1 microsecond') at time zone ${range.tz})::date,
        interval '1 day') d
    ), ev as (${source}),
    c as (select (at at time zone ${range.tz})::date as day, count(*)::int as n from ev where at >= ${range.start} and at < ${range.end} group by 1)
    select to_char(days.day, 'YYYY-MM-DD') as key, coalesce(c.n, 0)::int as value from days left join c using (day) order by days.day`;
  return rows.map((r) => ({ key: r.key, value: r.value }));
}

const src = {
  users: () => sql()`select created_at as at from public.users where deleted_at is null`,
  posts: () => sql()`select created_at as at from public.posts`,
  comments: () => sql()`select created_at as at from public.comments`,
  messages: () => sql()`select created_at as at from public.messages where kind <> 'system'`,
  reports: () => sql()`select created_at as at from public.reports`,
  events: () => sql()`select created_at as at from public.events`,
  communityJoins: () => sql()`select joined_at as at from public.community_members where status = 'active'`,
  communities: () => sql()`select created_at as at from public.communities`,
  moderation: () => sql()`select created_at as at from owner_admin.moderation_actions where kind <> 'note'`,
};

async function userCounts(range: Range) {
  const [r] = await sql()<
    { total: number; active24h: number; active7d: number; active30d: number; new_today: number; new_7d: number; new_30d: number; new_range: number; banned: number; suspended: number; verified: number; before_range: number }[]
  >`
    select
      count(*)::int as total,
      count(*) filter (where last_active_at > now() - interval '24 hours')::int as active24h,
      count(*) filter (where last_active_at > now() - interval '7 days')::int as active7d,
      count(*) filter (where last_active_at > now() - interval '30 days')::int as active30d,
      count(*) filter (where created_at >= date_trunc('day', now() at time zone ${range.tz}) at time zone ${range.tz})::int as new_today,
      count(*) filter (where created_at > now() - interval '7 days')::int as new_7d,
      count(*) filter (where created_at > now() - interval '30 days')::int as new_30d,
      count(*) filter (where created_at >= ${range.start} and created_at < ${range.end})::int as new_range,
      count(*) filter (where status = 'banned')::int as banned,
      count(*) filter (where status = 'suspended')::int as suspended,
      count(*) filter (where email_verified_at is not null)::int as verified,
      count(*) filter (where created_at < ${range.start})::int as before_range
    from public.users where deleted_at is null and status <> 'deleted'`;
  return r;
}

async function platformCounts() {
  const [r] = await sql()<
    { communities: number; communities_suspended: number; clubs: number; clubs_verified: number; posts: number; events_active: number; events_upcoming: number; reports_open: number; appeals_open: number }[]
  >`
    select
      (select count(*)::int from public.communities where status = 'active') as communities,
      (select count(*)::int from public.communities where status = 'suspended') as communities_suspended,
      (select count(*)::int from public.clubs where status not in ('rejected','suspended')) as clubs,
      (select count(*)::int from public.clubs where status = 'verified') as clubs_verified,
      (select count(*)::int from public.posts where status = 'active') as posts,
      (select count(*)::int from public.events where status = 'scheduled' and coalesce(ends_at, starts_at + interval '3 hours') >= now()) as events_active,
      (select count(*)::int from public.events where status = 'scheduled' and starts_at >= now()) as events_upcoming,
      (select count(*)::int from public.reports where status in ('open','reviewing')) as reports_open,
      (select count(*)::int from public.appeals where status = 'open') as appeals_open`;
  return r;
}

export type ActivityItem = { at: string; kind: string; title: string; detail: string; userId: string | null; tone: "neutral" | "good" | "warning" | "critical" };

async function recentActivity(limit = 14): Promise<ActivityItem[]> {
  const rows = await sql()<{ at: Date; kind: string; title: string; detail: string | null; user_id: string | null; tone: ActivityItem["tone"] }[]>`
    (select u.created_at as at, 'registration' as kind, coalesce(p.nickname, 'New account') as title, 'Registered' as detail, u.id as user_id, 'good' as tone
       from public.users u left join public.profiles p on p.user_id = u.id where u.deleted_at is null order by u.created_at desc limit ${limit})
    union all
    (select pa.created_at, 'payment', coalesce(p.nickname, 'Payment'),
            pa.status || ' · ' || to_char(pa.amount_cents / 100.0, 'FM999999990.00') || ' ' || upper(pa.currency), pa.user_id,
            case pa.status when 'paid' then 'good' when 'failed' then 'critical' when 'refunded' then 'warning' else 'neutral' end
       from public.payments pa left join public.profiles p on p.user_id = pa.user_id order by pa.created_at desc limit ${limit})
    union all
    (select m.created_at, 'moderation', coalesce(m.username, 'User'), replace(m.kind, '_', ' ') || ' · ' || left(m.reason, 80), m.user_id,
            case when m.kind in ('ban','suspension') then 'critical' when m.kind = 'warning' then 'warning' else 'neutral' end
       from owner_admin.moderation_actions m order by m.created_at desc limit ${limit})
    union all
    (select r.created_at, 'report', 'Report: ' || replace(r.reason, '_', ' '), r.target_type || ' reported', r.target_user_id, 'warning'
       from public.reports r order by r.created_at desc limit ${limit})
    union all
    (select a.created_at, 'appeal', coalesce(p.nickname, 'Appeal'), 'Appeal · ' || a.status, a.user_id, 'neutral'
       from public.appeals a left join public.profiles p on p.user_id = a.user_id order by a.created_at desc limit ${limit})
    order by at desc limit ${limit}`;
  return rows.map((r) => ({ at: r.at.toISOString(), kind: r.kind, title: r.title, detail: r.detail ?? "", userId: r.user_id, tone: r.tone }));
}

async function recentRegistrations(limit = 8) {
  return sql()<{ id: string; username: string | null; display_name: string | null; country_code: string | null; status: string; plan: string; created_at: Date }[]>`
    select u.id, p.nickname as username, p.display_name, p.country_code, u.status, u.plan, u.created_at
    from public.users u left join public.profiles p on p.user_id = u.id
    where u.deleted_at is null order by u.created_at desc limit ${limit}`;
}

async function recentModeration(limit = 8) {
  return sql()<{ id: string; user_id: string; username: string | null; kind: string; reason: string; expires_at: Date | null; created_at: Date }[]>`
    select id, user_id, username, kind, reason, expires_at, created_at from owner_admin.moderation_actions order by created_at desc limit ${limit}`;
}

function subscriptionSeries(range: Range, subs: { created: string; canceledAt: string | null }[], keys: string[]) {
  const started = new Map(keys.map((k) => [k, 0]));
  const ended = new Map(keys.map((k) => [k, 0]));
  const lo = range.start.getTime();
  const hi = range.end.getTime();
  for (const s of subs) {
    const c = Date.parse(s.created);
    if (c >= lo && c < hi) {
      const k = bucketKey(c, "day", range.tz);
      if (started.has(k)) started.set(k, started.get(k)! + 1);
    }
    if (s.canceledAt) {
      const x = Date.parse(s.canceledAt);
      if (x >= lo && x < hi) {
        const k = bucketKey(x, "day", range.tz);
        if (ended.has(k)) ended.set(k, ended.get(k)! + 1);
      }
    }
  }
  return keys.map((key) => ({ key, started: started.get(key) ?? 0, canceled: ended.get(key) ?? 0 }));
}

export async function overview(range: Range, refresh = false) {
  const [users, platform, signups, finance, subs, tx, activity, registrations, moderation, status] = await Promise.all([
    userCounts(range),
    platformCounts(),
    daily(range, src.users()),
    financeSummary(range, refresh),
    subscriptions(refresh),
    transactions(range, "all", refresh),
    recentActivity(),
    recentRegistrations(),
    recentModeration(),
    quickStatus(),
  ]);
  let running = users.before_range;
  const growth = signups.map((d) => {
    running += d.value;
    return { key: d.key, signups: d.value, total: running };
  });
  const keys = signups.map((d) => d.key);
  return {
    range: { key: range.key, label: range.label, start: range.start.toISOString(), end: range.end.toISOString(), days: range.days, tz: range.tz },
    users: {
      total: users.total,
      active24h: users.active24h,
      active7d: users.active7d,
      active30d: users.active30d,
      newToday: users.new_today,
      new7d: users.new_7d,
      new30d: users.new_30d,
      newInRange: users.new_range,
      banned: users.banned,
      suspended: users.suspended,
      verified: users.verified,
    },
    finance,
    subscriptions: { source: subs.source, stripeError: subs.stripeError, counts: subs.counts, byPlan: subs.byPlan, grants: subs.grants.filter((g) => g.status === "active").length },
    platform,
    status,
    series: {
      growth,
      revenue: finance.series.map((r) => ({ key: r.key, amount: r.amount })),
      subscriptions: subscriptionSeries(range, subs.subscriptions, keys),
    },
    lists: {
      activity,
      transactions: { source: tx.source, items: tx.items.slice(0, 8) },
      registrations: registrations.map((r) => ({ ...r, created_at: r.created_at.toISOString() })),
      moderation: moderation.map((m) => ({ ...m, expires_at: m.expires_at?.toISOString() ?? null, created_at: m.created_at.toISOString() })),
    },
    generatedAt: new Date().toISOString(),
  };
}

export async function analytics(range: Range) {
  const s = sql();
  const [signups, posts, comments, messages, reports, events, communities, moderation, users] = await Promise.all([
    daily(range, src.users()),
    daily(range, src.posts()),
    daily(range, src.comments()),
    daily(range, src.messages()),
    daily(range, src.reports()),
    daily(range, src.events()),
    daily(range, src.communities()),
    daily(range, src.moderation()),
    userCounts(range),
  ]);
  const communityJoins = await daily(range, src.communityJoins());
  const [cohort] = await s<{ members: number; subscribed: number }[]>`select count(*)::int as members, count(*) filter (where exists (select 1 from public.subscriptions sub where sub.user_id = u.id and sub.source = 'stripe' and sub.status = 'active' and sub.plan <> 'free'))::int as subscribed from public.users u where u.deleted_at is null and u.status <> 'deleted' and u.created_at >= ${range.start} and u.created_at < ${range.end}`;
  const [countries, plans, recency, reportReasons] = await Promise.all([
    s<{ country: string | null; users: number }[]>`
      select p.country_code as country, count(*)::int as users from public.users u left join public.profiles p on p.user_id = u.id
      where u.deleted_at is null and u.status <> 'deleted' group by 1 order by 2 desc limit 12`,
    s<{ plan: string; users: number }[]>`
      select plan, count(*)::int as users from public.users where deleted_at is null and status <> 'deleted' group by 1 order by 2 desc`,
    s<{ bucket: string; users: number }[]>`
      select bucket, count(*)::int as users from (
        select case when last_active_at is null then 'never'
                    when last_active_at > now() - interval '24 hours' then '24h'
                    when last_active_at > now() - interval '7 days' then '7d'
                    when last_active_at > now() - interval '30 days' then '30d'
                    else 'older' end as bucket
        from public.users where deleted_at is null and status <> 'deleted') x group by 1`,
    s<{ reason: string; reports: number }[]>`
      select reason, count(*)::int as reports from public.reports where created_at >= ${range.start} and created_at < ${range.end} group by 1 order by 2 desc limit 10`,
  ]);
  const sum = (x: Series) => x.reduce((a, d) => a + d.value, 0);
  let running = users.before_range;
  return {
    range: { key: range.key, label: range.label, start: range.start.toISOString(), end: range.end.toISOString(), days: range.days, tz: range.tz },
    totals: {
      signups: sum(signups),
      posts: sum(posts),
      comments: sum(comments),
      messages: sum(messages),
      reports: sum(reports),
      events: sum(events),
      communities: sum(communities),
      communityJoins: sum(communityJoins),
      moderation: sum(moderation),
    },
    series: {
      growth: signups.map((d) => {
        running += d.value;
        return { key: d.key, signups: d.value, total: running };
      }),
      content: signups.map((d, i) => ({ key: d.key, posts: posts[i]?.value ?? 0, comments: comments[i]?.value ?? 0, events: events[i]?.value ?? 0 })),
      messages,
      communities,
      communityJoins,
      safety: signups.map((d, i) => ({ key: d.key, reports: reports[i]?.value ?? 0, moderation: moderation[i]?.value ?? 0 })),
    },
    countries,
    plans,
    recency: ["24h", "7d", "30d", "older", "never"].map((b) => ({ bucket: b, users: recency.find((r) => r.bucket === b)?.users ?? 0 })),
    reportReasons,
    cohort,
    users: { total: users.total, active24h: users.active24h, active7d: users.active7d, active30d: users.active30d },
    generatedAt: new Date().toISOString(),
  };
}
