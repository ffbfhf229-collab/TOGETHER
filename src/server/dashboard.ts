import "server-only";
import type { Tx } from "./db";
import { planInfo, type Plan } from "@/lib/constants";

/**
 * Creator dashboard: numbers about what the member runs and posts.
 *
 * Scope is strictly the member's own: posts they wrote, clubs they own or
 * manage, communities they own or moderate, and events they created or that
 * belong to those groups. Every figure is counted from stored rows (joins,
 * likes, comments, saves, views, registrations); nothing is estimated, and a
 * week without activity shows as 0. Runs as the system role because some of
 * these rows (e.g. who viewed a post) aren't readable row by row by members;
 * only aggregates and what a group's managers can already see come back.
 */

export const DASHBOARD_WEEKS = 12;

export type DashboardGroup = {
  kind: "club" | "community";
  id: string;
  slug: string;
  name: string;
  role: string;
  /** Club: verification status. Community: public / private. */
  status: string;
  /** Club: the Club plan is active (it's listed publicly). */
  planActive: boolean | null;
  members: number;
  newMembers30: number;
  pending: number;
  upcomingEvents: number;
  manageHref: string;
};
export type DashboardEvent = { id: string; title: string; startsAt: string; registered: number; capacity: number | null; group: string | null; status: string };
export type DashboardPost = { id: string; excerpt: string; createdAt: string; likes: number; comments: number; saves: number; shares: number; views: number };
export type DashboardActivity = {
  kind: "joined" | "requested" | "registered" | "commented";
  at: string;
  who: string;
  target: string;
  href: string;
};
export type WeekPoint = { week: string; value: number };
export type Dashboard = {
  plan: { id: Plan; name: string; priceCents: number; postsPerWeek: number | null; postsThisWeek: number };
  totals: {
    members: number;
    newMembers30: number;
    newMembersPrev30: number;
    interactions30: number;
    interactionsPrev30: number;
    views30: number;
    viewsPrev30: number;
    registrations30: number;
    registrationsPrev30: number;
    pending: number;
  };
  memberWeeks: WeekPoint[];
  interactionWeeks: WeekPoint[];
  groups: DashboardGroup[];
  events: DashboardEvent[];
  topPosts: DashboardPost[];
  activity: DashboardActivity[];
};

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

export async function creatorDashboard(tx: Tx, userId: string): Promise<Dashboard> {
  const [me] = await tx<{ plan: Plan; posts_week: number }[]>`
    select m.plan,
           (select count(*)::int from public.posts p
             where p.author_id = m.id and p.created_at > now() - interval '7 days' and p.type <> 'club_announcement') as posts_week
      from public.members m where m.id = ${userId}`;
  const planId: Plan = me?.plan ?? "free";

  // Groups the member runs.
  const groups = await tx<{
    kind: "club" | "community"; id: string; slug: string; name: string; role: string; status: string; plan_active: boolean | null;
    members: number; new30: number; pending: number; upcoming: number;
  }[]>`
    select 'club' as kind, c.id, c.slug, c.name, cm.role, c.status, c.plan_active,
           c.member_count as members,
           (select count(*)::int from public.club_members x where x.club_id = c.id and x.status = 'active' and x.user_id <> ${userId} and x.joined_at > now() - interval '30 days') as new30,
           (select count(*)::int from public.club_members x where x.club_id = c.id and x.status = 'pending') as pending,
           (select count(*)::int from public.events e where e.club_id = c.id and e.status = 'scheduled' and e.starts_at > now()) as upcoming
      from public.club_members cm
      join public.clubs c on c.id = cm.club_id
     where cm.user_id = ${userId} and cm.status = 'active' and cm.role in ('owner', 'manager')
    union all
    select 'community', co.id, co.slug, co.name, ym.role, co.visibility, null,
           co.member_count,
           (select count(*)::int from public.community_members x where x.community_id = co.id and x.status = 'active' and x.user_id <> ${userId} and x.joined_at > now() - interval '30 days'),
           (select count(*)::int from public.community_members x where x.community_id = co.id and x.status = 'pending'),
           (select count(*)::int from public.events e where e.community_id = co.id and e.status = 'scheduled' and e.starts_at > now())
      from public.community_members ym
      join public.communities co on co.id = ym.community_id
     where ym.user_id = ${userId} and ym.status = 'active' and ym.role in ('owner', 'moderator') and co.status = 'active'
     order by members desc, name`;
  const clubIds = groups.filter((g) => g.kind === "club").map((g) => g.id);
  const communityIds = groups.filter((g) => g.kind === "community").map((g) => g.id);

  // Events: created by the member, or belonging to a group they run.
  const eventScope = tx`(e.creator_id = ${userId} or e.club_id = any(${clubIds}::uuid[]) or e.community_id = any(${communityIds}::uuid[]))`;

  const [totals] = await tx<{
    new30: number; new_prev30: number; inter30: number; inter_prev30: number; views30: number; views_prev30: number; reg30: number; reg_prev30: number;
  }[]>`
    with joins as (
      select joined_at from public.club_members where club_id = any(${clubIds}::uuid[]) and status = 'active' and user_id <> ${userId}
      union all
      select joined_at from public.community_members where community_id = any(${communityIds}::uuid[]) and status = 'active' and user_id <> ${userId}
    ),
    mine as (select id from public.posts where author_id = ${userId} and status <> 'removed'),
    inter as (
      select l.created_at as at from public.likes l where l.post_id in (select id from mine) and l.user_id <> ${userId}
      union all
      select c.created_at from public.comments c where c.post_id in (select id from mine) and c.author_id <> ${userId}
      union all
      select s.created_at from public.saved_posts s where s.post_id in (select id from mine) and s.user_id <> ${userId}
    ),
    views as (select viewed_at as at from public.post_views v where v.post_id in (select id from mine) and v.user_id <> ${userId}),
    regs as (
      select ep.created_at as at from public.event_participants ep join public.events e on e.id = ep.event_id
       where ep.status = 'registered' and ${eventScope} and ep.user_id <> ${userId}
    )
    select (select count(*)::int from joins where joined_at > now() - interval '30 days') as new30,
           (select count(*)::int from joins where joined_at <= now() - interval '30 days' and joined_at > now() - interval '60 days') as new_prev30,
           (select count(*)::int from inter where at > now() - interval '30 days') as inter30,
           (select count(*)::int from inter where at <= now() - interval '30 days' and at > now() - interval '60 days') as inter_prev30,
           (select count(*)::int from views where at > now() - interval '30 days') as views30,
           (select count(*)::int from views where at <= now() - interval '30 days' and at > now() - interval '60 days') as views_prev30,
           (select count(*)::int from regs where at > now() - interval '30 days') as reg30,
           (select count(*)::int from regs where at <= now() - interval '30 days' and at > now() - interval '60 days') as reg_prev30`;

  // Weekly series (Monday-start weeks, UTC), zero-filled.
  const weeks = tx`
    select generate_series(date_trunc('week', now()) - make_interval(weeks => ${DASHBOARD_WEEKS - 1}::int), date_trunc('week', now()), interval '1 week') as week`;
  const memberWeeks = await tx<{ week: Date; value: number }[]>`
    with w as (${weeks}),
    joins as (
      select joined_at from public.club_members where club_id = any(${clubIds}::uuid[]) and status = 'active' and user_id <> ${userId}
      union all
      select joined_at from public.community_members where community_id = any(${communityIds}::uuid[]) and status = 'active' and user_id <> ${userId}
    )
    select w.week, (select count(*)::int from joins j where j.joined_at >= w.week and j.joined_at < w.week + interval '1 week') as value
      from w order by w.week`;
  const interactionWeeks = await tx<{ week: Date; value: number }[]>`
    with w as (${weeks}),
    mine as (select id from public.posts where author_id = ${userId} and status <> 'removed'),
    inter as (
      select l.created_at as at from public.likes l where l.post_id in (select id from mine) and l.user_id <> ${userId}
      union all
      select c.created_at from public.comments c where c.post_id in (select id from mine) and c.author_id <> ${userId}
      union all
      select s.created_at from public.saved_posts s where s.post_id in (select id from mine) and s.user_id <> ${userId}
    )
    select w.week, (select count(*)::int from inter i where i.at >= w.week and i.at < w.week + interval '1 week') as value
      from w order by w.week`;

  const events = await tx<{ id: string; title: string; starts_at: Date; registered: number; capacity: number | null; group_name: string | null; status: string }[]>`
    select e.id, e.title, e.starts_at, e.participant_count as registered, e.max_participants as capacity,
           coalesce(cl.name, co.name) as group_name, e.status
      from public.events e
      left join public.clubs cl on cl.id = e.club_id
      left join public.communities co on co.id = e.community_id
     where ${eventScope} and e.status = 'scheduled' and e.starts_at > now()
     order by e.starts_at
     limit 8`;

  const topPosts = await tx<{ id: string; title: string | null; body: string; created_at: Date; like_count: number; comment_count: number; save_count: number; share_count: number; views: number }[]>`
    select p.id, p.title, p.body, p.created_at, p.like_count, p.comment_count, p.save_count, p.share_count,
           (select count(*)::int from public.post_views v where v.post_id = p.id and v.user_id <> ${userId}) as views
      from public.posts p
     where p.author_id = ${userId} and p.status <> 'removed' and p.created_at > now() - interval '90 days'
     order by (p.like_count + 2 * p.comment_count + 1.5 * p.save_count + p.share_count) desc, p.created_at desc
     limit 5`;

  // Recent activity around the member's groups, events and posts. Only people
  // the member hasn't blocked (and who haven't blocked them).
  const activity = await tx<{ kind: DashboardActivity["kind"]; at: Date; who: string; target: string; href: string }[]>`
    with feed as (
      select case when x.status = 'pending' then 'requested' else 'joined' end as kind, x.joined_at as at, x.user_id as who_id,
             c.name as target, '/clubs/' || c.slug || case when x.status = 'pending' then '/manage' else '' end as href
        from public.club_members x join public.clubs c on c.id = x.club_id
       where x.club_id = any(${clubIds}::uuid[]) and x.role = 'member' and x.joined_at > now() - interval '60 days'
      union all
      select case when x.status = 'pending' then 'requested' else 'joined' end, x.joined_at, x.user_id,
             co.name, '/communities/' || co.slug || case when x.status = 'pending' then '?tab=manage' else '' end
        from public.community_members x join public.communities co on co.id = x.community_id
       where x.community_id = any(${communityIds}::uuid[]) and x.role = 'member' and x.status in ('active', 'pending')
         and x.joined_at > now() - interval '60 days'
      union all
      select 'registered', ep.created_at, ep.user_id, e.title, '/events/' || e.id
        from public.event_participants ep join public.events e on e.id = ep.event_id
       where ep.status = 'registered' and ${eventScope} and ep.user_id <> ${userId} and ep.created_at > now() - interval '60 days'
      union all
      select 'commented', cm.created_at, cm.author_id, coalesce(nullif(p.title, ''), left(p.body, 60)), '/post/' || p.id
        from public.comments cm join public.posts p on p.id = cm.post_id
       where p.author_id = ${userId} and cm.author_id <> ${userId} and cm.created_at > now() - interval '60 days'
    )
    select f.kind, f.at, pr.nickname as who, f.target, f.href
      from feed f
      join public.profiles pr on pr.user_id = f.who_id
     where not exists (select 1 from public.blocks b
                        where (b.blocker_id = ${userId} and b.blocked_id = f.who_id) or (b.blocker_id = f.who_id and b.blocked_id = ${userId}))
     order by f.at desc
     limit 12`;

  const plan = planInfo(planId);
  return {
    plan: { id: planId, name: plan.name, priceCents: plan.monthlyCents ?? 0, postsPerWeek: plan.entitlements.postsPerWeek, postsThisWeek: me?.posts_week ?? 0 },
    totals: {
      members: groups.reduce((n, g) => n + g.members, 0),
      newMembers30: totals?.new30 ?? 0,
      newMembersPrev30: totals?.new_prev30 ?? 0,
      interactions30: totals?.inter30 ?? 0,
      interactionsPrev30: totals?.inter_prev30 ?? 0,
      views30: totals?.views30 ?? 0,
      viewsPrev30: totals?.views_prev30 ?? 0,
      registrations30: totals?.reg30 ?? 0,
      registrationsPrev30: totals?.reg_prev30 ?? 0,
      pending: groups.reduce((n, g) => n + g.pending, 0),
    },
    memberWeeks: memberWeeks.map((w) => ({ week: iso(w.week), value: w.value })),
    interactionWeeks: interactionWeeks.map((w) => ({ week: iso(w.week), value: w.value })),
    groups: groups.map((g) => ({
      kind: g.kind,
      id: g.id,
      slug: g.slug,
      name: g.name,
      role: g.role,
      status: g.status,
      planActive: g.plan_active,
      members: g.members,
      newMembers30: g.new30,
      pending: g.pending,
      upcomingEvents: g.upcoming,
      manageHref: g.kind === "club" ? `/clubs/${g.slug}/manage` : `/communities/${g.slug}?tab=manage`,
    })),
    events: events.map((e) => ({ id: e.id, title: e.title, startsAt: iso(e.starts_at), registered: e.registered, capacity: e.capacity, group: e.group_name, status: e.status })),
    topPosts: topPosts.map((p) => ({
      id: p.id,
      excerpt: (p.title || p.body || "").slice(0, 120),
      createdAt: iso(p.created_at),
      likes: p.like_count,
      comments: p.comment_count,
      saves: p.save_count,
      shares: p.share_count,
      views: p.views,
    })),
    activity: activity.map((a) => ({ kind: a.kind, at: iso(a.at), who: a.who, target: a.target, href: a.href })),
  };
}
