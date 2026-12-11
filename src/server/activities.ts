import "server-only";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { selectPosts, viewerOf } from "./posts";
import { ACTIVITY_CATEGORIES, TEAM_POST_TYPES, type ActivityScope, type ActivityWhen } from "@/lib/constants";
import type { Post } from "@/lib/types";

export type ActivityQuery = {
  q: string;
  /** An interest id from ACTIVITY_CATEGORIES, "other" (anything else), or null for all. */
  category: string | null;
  city: string | null;
  when: ActivityWhen;
  scope: ActivityScope;
  offset: number;
  limit: number;
};

const TEAM = TEAM_POST_TYPES as string[];
const LISTED = ACTIVITY_CATEGORIES.map((c) => c.id) as string[];

/**
 * Activities are the team posts ("find teammates", "find a football team",
 * "find participants"). They go through the same visibility rules as the feed
 * (blocks, age groups, friends-only, removed authors), so this list never shows
 * an activity the member couldn't open.
 *
 *  • open:    active activities that haven't started more than 2 hours ago
 *  • joined:  ones the member applied to (waiting or accepted)
 *  • hosting: the member's own (active or closed)
 */
export async function listActivities(tx: Tx, user: SessionUser, o: ActivityQuery): Promise<{ items: Post[]; nextOffset: number | null }> {
  const conds = [tx`p.type = any(${TEAM}::text[])`];
  if (o.scope === "open") conds.push(tx`p.status = 'active' and (p.event_at is null or p.event_at > now() - interval '2 hours')`);
  if (o.scope === "joined") {
    conds.push(tx`p.status <> 'removed' and exists (select 1 from public.post_applications a
                   where a.post_id = p.id and a.applicant_id = ${user.id} and a.status in ('pending', 'accepted'))`);
  }
  if (o.scope === "hosting") conds.push(tx`p.author_id = ${user.id} and p.status <> 'removed'`);

  if (o.category === "other") conds.push(tx`(p.category_id is null or p.category_id <> all(${LISTED}::text[]))`);
  else if (o.category) conds.push(tx`p.category_id = ${o.category}`);

  if (o.q) {
    const like = `%${o.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conds.push(tx`(p.title ilike ${like} or p.body ilike ${like} or p.activity ilike ${like} or i.name ilike ${like})`);
  }
  // A hidden city is never matched: filtering on it would reveal it.
  if (o.city) conds.push(tx`lower(p.city) = lower(${o.city}) and (p.author_id = ${user.id} or coalesce(ps.show_city, true))`);

  if (o.when === "today") conds.push(tx`p.event_at >= date_trunc('day', now()) and p.event_at < date_trunc('day', now()) + interval '1 day'`);
  else if (o.when === "week") conds.push(tx`p.event_at >= now() - interval '2 hours' and p.event_at < now() + interval '7 days'`);
  else if (o.when === "month") conds.push(tx`p.event_at >= now() - interval '2 hours' and p.event_at < now() + interval '30 days'`);

  const where = conds.reduce((a, c) => tx`${a} and ${c}`);
  const orderBy =
    o.scope === "open"
      ? tx`coalesce(p.promoted_until > now(), false) desc, (p.event_at is null), p.event_at asc, p.created_at desc`
      : tx`(p.status = 'active') desc, (p.event_at is null), p.event_at asc, p.created_at desc`;

  const rows = await selectPosts(tx, viewerOf(user), { where, orderBy, limit: o.limit + 1, offset: o.offset });
  return { items: rows.slice(0, o.limit), nextOffset: rows.length > o.limit ? o.offset + o.limit : null };
}
