import "server-only";
import { z } from "zod";
import { dropTotal, sql } from "../db";
import { notFound } from "../http";

export const userListQuery = z.object({
  q: z.string().trim().max(200).default(""),
  status: z.enum(["all", "active", "suspended", "banned", "deleted"]).default("all"),
  plan: z.enum(["all", "free", "premium", "legacy"]).default("all"),
  joined: z.enum(["all", "today", "7d", "30d", "90d"]).default("all"),
  sort: z.enum(["created_desc", "created_asc", "active_desc", "name_asc"]).default("created_desc"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type UserListQuery = z.infer<typeof userListQuery>;

const PAGE = 25;
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type UserRow = {
  id: string;
  username: string | null;
  email: string;
  status: string;
  suspended_until: Date | null;
  plan: string;
  created_at: Date;
  last_active_at: Date | null;
  moderation_count: number;
};

/** Members, searchable by username, e-mail or ID. All values are bound parameters. */
export async function listUsers(q: UserListQuery) {
  const s = sql();
  const term = q.q;
  const like = `%${likeEscape(term)}%`;
  const idMatch = UUID.test(term) ? term.toLowerCase() : null;
  const joinedDays = q.joined === "all" ? null : q.joined === "today" ? 1 : Number(q.joined.replace("d", ""));
  const order = {
    created_desc: s`u.created_at desc, u.id`,
    created_asc: s`u.created_at asc, u.id`,
    active_desc: s`u.last_active_at desc nulls last, u.id`,
    name_asc: s`lower(coalesce(p.nickname, u.email)) asc, u.id`,
  }[q.sort];
  const rows = await s<(UserRow & { total: number })[]>`
    select u.id, p.nickname as username, u.email, u.status, u.suspended_until, u.plan, u.created_at, u.last_active_at,
           (select count(*)::int from owner_admin.moderation_actions m where m.user_id = u.id) as moderation_count,
           count(*) over ()::int as total
    from public.users u
    left join public.profiles p on p.user_id = u.id
    where (${term} = '' or u.id::text = ${idMatch ?? ""} or u.email ilike ${like} or p.nickname ilike ${like} or p.display_name ilike ${like})
      and (${q.status} = 'all' or u.status = ${q.status})
      and (${q.plan} = 'all' or u.plan = ${q.plan} or (${q.plan} = 'legacy' and u.plan in ('plus', 'master')))
      and (${joinedDays}::int is null or u.created_at >= now() - make_interval(days => ${joinedDays ?? 0}))
    order by ${order}
    limit ${PAGE} offset ${(q.page - 1) * PAGE}`;
  return {
    users: dropTotal(rows),
    total: rows[0]?.total ?? 0,
    page: q.page,
    pageSize: PAGE,
  };
}

/** One member: account, subscription, payments, moderation history, activity. */
export async function userProfile(id: string) {
  const s = sql();
  const [user] = await s<
    {
      id: string; email: string; username: string | null; display_name: string | null; status: string; status_reason: string | null;
      suspended_until: Date | null; plan: string; role: string; created_at: Date; last_active_at: Date | null; deleted_at: Date | null;
      email_verified_at: Date | null; age_verified: boolean; stripe_customer_id: string | null; city: string | null; country_code: string | null;
    }[]
  >`
    select u.id, u.email, p.nickname as username, p.display_name, u.status, u.status_reason, u.suspended_until, u.plan, u.role,
           u.created_at, u.last_active_at, u.deleted_at, u.email_verified_at, u.age_verified, u.stripe_customer_id, p.city, p.country_code
    from public.users u left join public.profiles p on p.user_id = u.id where u.id = ${id}`;
  if (!user) throw notFound("Member not found.");
  const [subscriptions, payments, moderation, safety, appeals, activity, reports, staffLog] = await Promise.all([
    s`select id, plan, source, status, current_period_end, cancel_at_period_end, canceled_at, created_at, stripe_subscription_id
      from public.subscriptions where user_id = ${id} order by created_at desc limit 20`,
    s`select id, kind, plan, amount_cents, currency, status, description, created_at, stripe_payment_intent_id, stripe_invoice_id
      from public.payments where user_id = ${id} order by created_at desc limit 50`,
    s`select id, kind, reason, expires_at, metadata, created_at from owner_admin.moderation_actions where user_id = ${id} order by created_at desc limit 100`,
    s`select id, kind, scope, category, explanation, source, status, starts_at, ends_at, created_at
      from public.safety_actions where user_id = ${id} order by created_at desc limit 50`,
    s`select id, target_type, status, message, resolution, created_at, handled_at from public.appeals where user_id = ${id} order by created_at desc limit 20`,
    s`select
        (select count(*)::int from public.posts where author_id = ${id}) as posts,
        (select count(*)::int from public.posts where author_id = ${id} and status = 'removed') as posts_removed,
        (select count(*)::int from public.events where creator_id = ${id}) as events,
        (select count(*)::int from public.communities where owner_id = ${id}) as communities_owned,
        (select count(*)::int from public.clubs where owner_id = ${id}) as clubs_owned,
        (select count(*)::int from public.sessions where user_id = ${id} and expires_at > now()) as active_sessions`,
    s`select
        (select count(*)::int from public.reports where target_user_id = ${id}) as received,
        (select count(*)::int from public.reports where target_user_id = ${id} and status in ('open', 'reviewing')) as open,
        (select count(*)::int from public.reports where reporter_id = ${id}) as filed`,
    s`select id::text, action, details, created_at from public.audit_log
      where target_type = 'user' and target_id = ${id} order by created_at desc limit 30`,
  ]);
  const recentPosts = await s`
    select id, coalesce(nullif(title, ''), left(body, 80)) as title, status, created_at from public.posts
    where author_id = ${id} order by created_at desc limit 5`;
  return { user, subscriptions, payments, moderation, safety, appeals, activity: activity[0], reports: reports[0], staffLog, recentPosts };
}
