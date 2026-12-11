import "server-only";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { selectPosts, viewerOf } from "./posts";
import { clubSelect, toClub, eventSelect, eventVisible, toEvent, communitySelect, toCommunity, type ClubRow, type CommunityRow, type EventRow } from "./groups";
import { mediaUrl } from "./storage";
import type { Interest, SearchPerson, SearchResults } from "@/lib/types";
import { TEAM_POST_TYPES, type SearchScope } from "@/lib/constants";

export type SearchOptions = {
  /** What the member typed (trimmed, at most 60 characters). */
  q: string;
  scope: SearchScope;
  /** Only things about this topic (an interest id). */
  interest: string | null;
  /** Only things in the member's own city. */
  nearMe: boolean;
  /** Order of a single kind: best match (default), newest first, or most popular. People always use best match. */
  sort?: SearchSort;
};

export type SearchSort = "relevance" | "newest" | "popular";
export const SEARCH_SORTS: SearchSort[] = ["relevance", "newest", "popular"];

/** How many of each kind "All" shows; a single kind shows up to 30. */
const PREVIEW = { people: 5, activities: 4, communities: 4, posts: 4, videos: 4, clubs: 4, events: 4, interests: 6 } as const;
const TEAM = TEAM_POST_TYPES as string[];
const FULL = 30;

const likePattern = (s: string) => "%" + s.replace(/[%_\\]/g, "\\$&") + "%";
const prefixPattern = (s: string) => s.replace(/[%_\\]/g, "\\$&") + "%";

type PersonRow = {
  id: string; nickname: string; display_name: string | null; avatar_id: string | null; bio: string; city: string | null;
  is_friend: boolean; following: boolean; mutual: number; shared: number;
};

/**
 * Global search over people, activities, clubs, communities, events, posts,
 * videos and topics.
 *
 * Every kind reuses the visibility rules of the screen it links to, so search
 * never shows more than browsing would:
 *   • people: same age group only, never blocked or invisible members (unless
 *     already friends), profile visibility respected, a hidden city is never
 *     matched by the city filter
 *   • posts and videos: the feed's post visibility (friends-only, minors,
 *     private communities, removed posts, blocks) plus the member's hidden posts
 *   • activities: the Activities page's open list (active, not started more than
 *     2 hours ago) under the feed's post visibility; Posts leaves these out so
 *     nothing shows twice, but past and closed activities are still found there
 *   • clubs: verified and active clubs only
 *   • communities: active ones the member's age group may join (the Communities
 *     page's list); they have no city, so "Near me" leaves them out
 *   • events: upcoming, scheduled events in the member's age group
 */
export async function search(tx: Tx, user: SessionUser, o: SearchOptions): Promise<SearchResults> {
  // A single character matches almost everything: treat it as no text.
  const q = o.q.length >= 2 ? o.q : "";
  const like = likePattern(q);
  const prefix = prefixPattern(q);
  const want = (k: Exclude<SearchScope, "all"> | "interests") => o.scope === "all" || o.scope === k;
  const sort: SearchSort = o.scope === "all" ? "relevance" : (o.sort ?? "relevance");
  const take = (k: keyof typeof PREVIEW) => (o.scope === "all" ? PREVIEW[k] : FULL);

  const [me] = await tx<{ city: string | null }[]>`select city from public.profiles where user_id = ${user.id}`;
  const city = o.nearMe ? (me?.city ?? null) : null;
  const [interest] = o.interest
    ? await tx<Interest[]>`select id, name, icon, color from public.interests where id = ${o.interest} and active`
    : [];
  const topic = interest?.id ?? null;

  const empty: SearchResults = { people: [], activities: [], communities: [], posts: [], videos: [], clubs: [], events: [], interests: [], interest: interest ?? null, city, peopleHidden: false };
  // Nothing to look for: a query of at least 2 characters, or a topic.
  if (!q && !topic) return empty;
  // "Near me" without a city on the profile matches nothing rather than everything.
  if (o.nearMe && !city) return empty;

  const peopleHidden = user.needsGuardian;
  const v = viewerOf(user);

  const people = async (): Promise<SearchPerson[]> => {
    if (!want("people") || peopleHidden) return [];
    const rows = await tx<PersonRow[]>`
      select * from (
        select pr.user_id as id, pr.nickname, pr.display_name, pr.avatar_id, pr.bio,
               case when coalesce(ps.show_city, true) then pr.city end as city,
               exists (select 1 from public.friendships f
                        where f.user_a = least(pr.user_id, ${user.id}::uuid) and f.user_b = greatest(pr.user_id, ${user.id}::uuid)) as is_friend,
               exists (select 1 from public.follows f where f.follower_id = ${user.id} and f.followee_id = pr.user_id) as following,
               (select count(*)::int from public.friendships f1
                  join public.friendships f2 on (case when f1.user_a = ${user.id} then f1.user_b else f1.user_a end)
                                              = (case when f2.user_a = pr.user_id then f2.user_b else f2.user_a end)
                 where ${user.id} in (f1.user_a, f1.user_b) and pr.user_id in (f2.user_a, f2.user_b)) as mutual,
               (select count(*)::int from public.user_interests ui
                 where ui.user_id = pr.user_id
                   and ui.interest_id in (select interest_id from public.user_interests where user_id = ${user.id})) as shared,
               coalesce(ps.invisible, false) as invisible,
               coalesce(ps.profile_visibility, 'everyone') as visibility,
               m.last_active_at
          from public.profiles pr
          join public.members m on m.id = pr.user_id
          left join public.user_privacy_settings ps on ps.user_id = pr.user_id
         where pr.user_id <> ${user.id}
           and pr.onboarding_completed_at is not null
           and m.status = 'active' and not m.needs_guardian
           and m.is_minor = ${user.isMinor}
           and not exists (select 1 from public.blocks b
                            where (b.blocker_id = ${user.id} and b.blocked_id = pr.user_id)
                               or (b.blocker_id = pr.user_id and b.blocked_id = ${user.id}))
           and (${q} = '' or pr.nickname ilike ${like} or pr.display_name ilike ${like})
           and (${topic}::text is null
                or exists (select 1 from public.user_interests ui where ui.user_id = pr.user_id and ui.interest_id = ${topic}::text))
           and (${city}::text is null or (coalesce(ps.show_city, true) and lower(pr.city) = lower(${city}::text)))
      ) c
      where c.visibility <> 'only_me'
        and (c.is_friend or (not c.invisible and c.visibility = 'everyone'))
      order by (lower(c.nickname) = lower(${q})) desc,
               (c.nickname ilike ${prefix} or c.display_name ilike ${prefix}) desc,
               c.is_friend desc, c.following desc, c.mutual desc, c.shared desc, c.last_active_at desc
      limit ${take("people")}`;
    return rows.map((r) => ({
      id: r.id,
      nickname: r.nickname,
      displayName: r.display_name,
      avatarUrl: mediaUrl(r.avatar_id),
      bio: r.bio,
      city: r.city,
      sharedInterests: r.shared,
      mutualFriends: r.mutual,
      isFriend: r.is_friend,
      following: r.following,
    }));
  };

  const openActivity = tx`(p.status = 'active' and (p.event_at is null or p.event_at > now() - interval '2 hours'))`;

  const activities = () => {
    if (!want("activities")) return Promise.resolve([]);
    return selectPosts(tx, v, {
      where: tx`p.type = any(${TEAM}::text[]) and ${openActivity}
                and (${q} = '' or (coalesce(p.title, '') || ' ' || p.body || ' ' || coalesce(p.activity, '')) ilike ${like} or i.name ilike ${like})
                and (${topic}::text is null or p.category_id = ${topic}::text or ${topic}::text = any(p.tags))
                and (${city}::text is null or (lower(p.city) = lower(${city}::text) and (p.author_id = ${user.id} or coalesce(ps.show_city, true))))`,
      orderBy:
        sort === "newest" ? tx`p.created_at desc`
        : sort === "popular" ? tx`(p.like_count + 2 * p.comment_count) desc, p.created_at desc`
        : tx`(p.title is not null and p.title ilike ${like}) desc, (p.event_at is null), p.event_at asc, p.created_at desc`,
      limit: take("activities"),
    });
  };

  const communities = async () => {
    if (!want("communities") || city) return [];
    const rows = await tx<CommunityRow[]>`
      ${communitySelect(tx, user.id)}
       where c.status = 'active'
         and (c.age_policy = 'all_ages' or c.age_policy = ${user.isMinor ? "minors_only" : "adults_only"} or cm.status = 'active')
         and (${q} = '' or c.name ilike ${like} or c.description ilike ${like})
         and (${topic}::text is null or c.category_id = ${topic}::text)
       order by ${sort === "newest" ? tx`c.created_at desc` : sort === "popular" ? tx`c.member_count desc, c.created_at desc`
                : tx`(c.name ilike ${prefix}) desc, (c.name ilike ${like}) desc, (cm.status = 'active') desc nulls last, c.member_count desc, c.created_at desc`}
       limit ${take("communities")}`;
    return rows.map(toCommunity);
  };

  const posts = (videos: boolean) => {
    if (!want(videos ? "videos" : "posts")) return Promise.resolve([]);
    const hasVideo = tx`exists (select 1 from public.post_media spm join public.media smd on smd.id = spm.media_id
                                 where spm.post_id = p.id and smd.kind = 'video')`;
    return selectPosts(tx, v, {
      where: tx`not exists (select 1 from public.hidden_posts h where h.user_id = ${user.id} and h.post_id = p.id)
                and (${q} = '' or (coalesce(p.title, '') || ' ' || p.body) ilike ${like} or lower(${q}) = any(p.tags))
                and (${topic}::text is null or p.category_id = ${topic}::text or ${topic}::text = any(p.tags))
                and (${city}::text is null or (lower(p.city) = lower(${city}::text) and (p.author_id = ${user.id} or coalesce(ps.show_city, true))))
                and not (p.type = any(${TEAM}::text[]) and ${openActivity})
                and ${videos ? hasVideo : tx`not ${hasVideo}`}`,
      orderBy:
        sort === "newest" ? tx`p.created_at desc`
        : sort === "popular" ? tx`(p.like_count + 2 * p.comment_count) desc, p.created_at desc`
        : tx`(p.title is not null and p.title ilike ${like}) desc,
                  (p.like_count + 2 * p.comment_count + 1)::float8
                    / power(extract(epoch from now() - p.created_at) / 3600.0 + 2, 0.8) desc`,
      limit: take(videos ? "videos" : "posts"),
    });
  };

  const clubs = async () => {
    if (!want("clubs")) return [];
    const rows = await tx<ClubRow[]>`
      ${clubSelect(tx, user.id)}
       where cl.status = 'verified' and cl.plan_active
         and (${q} = '' or cl.name ilike ${like} or cl.organization_name ilike ${like} or cl.description ilike ${like} or cl.city ilike ${like})
         and (${topic}::text is null or cl.category_id = ${topic}::text)
         and (${city}::text is null or lower(cl.city) = lower(${city}::text))
       order by ${sort === "newest" ? tx`cl.verified_at desc nulls last, cl.created_at desc` : sort === "popular" ? tx`cl.member_count desc, cl.created_at desc`
                : tx`(cl.name ilike ${prefix}) desc, (cl.name ilike ${like}) desc, (cm.user_id is not null) desc, cl.member_count desc, cl.created_at desc`}
       limit ${take("clubs")}`;
    return rows.map(toClub);
  };

  const events = async () => {
    if (!want("events")) return [];
    const rows = await tx<EventRow[]>`
      ${eventSelect(tx, user.id)}
       where ${eventVisible(tx, user)}
         and e.status = 'scheduled'
         and coalesce(e.ends_at, e.starts_at + interval '3 hours') > now()
         and (${q} = '' or e.title ilike ${like} or e.description ilike ${like} or e.venue_name ilike ${like} or e.city ilike ${like})
         and (${topic}::text is null or e.category_id = ${topic}::text)
         and (${city}::text is null or lower(e.city) = lower(${city}::text))
       order by ${sort === "newest" ? tx`e.created_at desc` : sort === "popular" ? tx`e.participant_count desc, e.starts_at asc` : tx`(e.title ilike ${like}) desc, e.starts_at asc`}
       limit ${take("events")}`;
    return rows.map((r) => toEvent(r, user));
  };

  const interests = async () => {
    if (o.scope !== "all" || !q) return [];
    return tx<Interest[]>`
      select id, name, icon, color from public.interests
       where active and (name ilike ${like} or id ilike ${like})
       order by (name ilike ${prefix}) desc, sort_order, name
       limit ${PREVIEW.interests}`;
  };

  // One transaction, so the queries run one after another on its connection.
  const p = await people();
  const acts = await activities();
  const co = await communities();
  const ps = await posts(false);
  const vs = await posts(true);
  const cs = await clubs();
  const es = await events();
  const is = await interests();
  return { people: p, activities: acts, communities: co, posts: ps, videos: vs, clubs: cs, events: es, interests: [...is], interest: interest ?? null, city, peopleHidden };
}
