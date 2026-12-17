import { handler } from "@/server/api";

export const GET = handler({ auth: "staff" }, async ({ db, user }) => {
  return db(async (tx) => {
    const [u] = await tx`
      select count(*)::int as total,
             count(*) filter (where created_at > now() - interval '7 days')::int as new_7d,
             count(*) filter (where last_active_at > now() - interval '1 day')::int as active_1d,
             count(*) filter (where last_active_at > now() - interval '30 days')::int as active_30d,
             count(*) filter (where is_minor)::int as minors,
             count(*) filter (where status = 'suspended')::int as suspended,
             count(*) filter (where status = 'banned')::int as banned,
             count(*) filter (where plan = 'premium')::int as premium,
             count(*) filter (where plan in ('plus', 'master'))::int as legacy
        from public.members where status <> 'deleted'`;
    const [p] = await tx`
      select count(*) filter (where status <> 'removed')::int as total,
             count(*) filter (where created_at > now() - interval '7 days')::int as new_7d,
             count(*) filter (where status = 'removed')::int as removed,
             count(*) filter (where promoted_until > now())::int as promoted
        from public.posts`;
    const [r] = await tx`
      select count(*) filter (where status = 'open')::int as open,
             count(*) filter (where status = 'reviewing')::int as reviewing,
             count(*) filter (where status in ('open','reviewing') and priority = 0)::int as urgent
        from public.reports`;
    const [c] = await tx`
      select count(*) filter (where status = 'verified')::int as verified,
             count(*) filter (where status in ('pending', 'under_review', 'needs_info'))::int as queue,
             count(*) filter (where status = 'verified' and plan_active)::int as active
        from public.clubs`;
    const [g] = await tx`select count(*)::int as communities from public.communities where status = 'active'`;
    const [sup] = await tx`select count(*)::int as open from public.support_requests where status = 'open'`;
    const [e] = await tx`
      select count(*) filter (where status = 'scheduled' and starts_at > now())::int as upcoming,
             count(*) filter (where venue_status = 'pending' and status = 'scheduled')::int as venue_queue
        from public.events`;
    const [money] = await tx`
      select coalesce(sum(amount_cents - refunded_cents) filter (where status in ('paid', 'refunded') and created_at > now() - interval '30 days'), 0)::int as revenue_30d,
             count(*) filter (where status = 'failed' and created_at > now() - interval '30 days')::int as failed_30d
        from public.payments`;
    const [s] = await tx`
      select count(*) filter (where plan = 'club' and status in ('active','trialing','past_due'))::int as club,
             count(*) filter (where plan = 'premium' and status in ('active','trialing','past_due'))::int as premium,
             count(*) filter (where status = 'past_due')::int as past_due
        from public.subscriptions`;
    const signups = await tx<{ day: string; n: number }[]>`
      select to_char(d, 'YYYY-MM-DD') as day,
             (select count(*)::int from public.members m where m.created_at >= d and m.created_at < d + interval '1 day') as n
        from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d
       order by d`;
    const posts = await tx<{ day: string; n: number }[]>`
      select to_char(d, 'YYYY-MM-DD') as day,
             (select count(*)::int from public.posts x where x.created_at >= d and x.created_at < d + interval '1 day') as n
        from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d
       order by d`;
    // Revenue is for administrators only; moderators see the counts.
    return { users: u, posts: p, reports: r, clubs: c, communities: g.communities, support: sup.open, events: e, money: user.role === "admin" ? money : null, subscriptions: s, series: { signups, posts } };
  });
});
