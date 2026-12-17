import "server-only";
import type { Tx } from "./db";
import { kindFilter, visiblePostFilter, selectPosts, type Viewer } from "./posts";
import { TEAM_POST_TYPES, type FeedKind } from "@/lib/constants";
import { GAMING_INTERESTS, normalizeFeedPrefs, type FeedShowKey } from "@/lib/feed-prefs";
import type { Post, RecommendationReason } from "@/lib/types";

/**
 * "For you" recommendation engine.
 *
 * 1. Candidates: visible posts from the last 90 days (not yours, not hidden,
 *    not from a creator you asked to see less of).
 * 2. Score: a weighted sum of real signals, multiplied by freshness:
 *      interests you picked · interests learned from your likes, comments and
 *      hides (user_interest_affinity, maintained by database triggers) ·
 *      matching tags · friends and people you follow · your clubs and
 *      communities · creators you engage with · same city / country · shared
 *      language · real engagement (likes, comments, saves, shares) · paid
 *      promotion · "more like this" on a creator or topic — minus posts
 *      you've already seen and "not interested" feedback. Topics you hid
 *      are never recommended. Feed preferences (Settings, Feed) add the
 *      member's own languages and favourite games, and leave out the kinds
 *      of posts they switched off.
 * 3. Diversity: the 2nd, 3rd… post of the same creator or category is damped,
 *    so one author or topic can't fill the feed.
 * 4. Each post carries the strongest reason it was recommended.
 *
 * Ranking happens over a fixed snapshot ("before"), so pages stay stable
 * while new posts arrive. Nothing here is invented: every number comes from
 * stored interactions.
 */
export const WEIGHTS = {
  base: 1,
  interest: 3,
  learnedAffinity: 0.3,
  tagMatch: 1,
  sameCity: 2,
  sameCountry: 0.6,
  sharedLanguage: 1.2,
  feedLanguage: 1.5,
  favouriteGame: 2.5,
  friend: 3,
  following: 2.2,
  clubMember: 2.5,
  communityMember: 2,
  creatorAffinity: 1.2,
  engagement: 0.9,
  promoted: 4,
  moreLikeThisCreator: 1.5,
  moreLikeThisCategory: 1.2,
  alreadySeen: -5,
  notInterestedCreator: -2.5,
  notInterestedCategory: -1.2,
} as const;

/** How much each further post of the same creator / category is worth. */
export const DIVERSITY = { sameCreator: 0.55, sameCategory: 0.85 } as const;
/** Freshness: 0.35 floor plus a decay with a 72-hour time constant. */
const FRESH_FLOOR = 0.35;
const FRESH_HOURS = 72;

type Ranked = { id: string; reason: RecommendationReason["kind"]; detail: string | null; score: number };

export async function rankForYou(tx: Tx, v: Viewer, opts: { offset: number; limit: number; before: Date; kind?: FeedKind; relaxed?: boolean }): Promise<Ranked[]> {
  const [me] = await tx<{ city: string | null; country_code: string | null; languages: string[]; interests: string[]; interest_names: string[] }[]>`
    select pr.city, pr.country_code, pr.languages,
           coalesce(array_agg(ui.interest_id) filter (where ui.interest_id is not null), '{}') as interests,
           coalesce(array_agg(lower(i.name)) filter (where i.name is not null), '{}') as interest_names
      from public.profiles pr
      left join public.user_interests ui on ui.user_id = pr.user_id
      left join public.interests i on i.id = ui.interest_id
     where pr.user_id = ${v.id}
     group by pr.user_id`;
  const [pref] = await tx<{ feed: unknown }[]>`select feed from public.user_preferences where user_id = ${v.id}`;
  const feed = normalizeFeedPrefs(pref?.feed);
  const W = WEIGHTS;
  const city = me?.city ?? null;
  const country = me?.country_code ?? null;
  const video = kindFilter(tx, opts.kind);
  const games = feed.games.map((g) => g.toLowerCase());
  const gamePatterns = games.map((g) => `%${g.replace(/[\\%_]/g, "\\$&")}%`);
  const muted = opts.relaxed ? tx`` : feedExclusions(tx, opts.kind, feed.show);
  const window = opts.relaxed ? tx`` : tx`and p.created_at > now() - interval '90 days'`;

  return tx<Ranked[]>`
    with signals as (
      select p.id, p.author_id, p.category_id, p.created_at,
             (p.category_id = any(${me?.interests ?? []}::text[])) as s_interest,
             coalesce((select a.score from public.user_interest_affinity a where a.user_id = ${v.id} and a.interest_id = p.category_id), 0) as s_affinity,
             (p.tags && ${me?.interest_names ?? []}::text[]) as s_tag,
             -- Same city counts only within the viewer's age group: location never links teens and adults.
             (${city}::text is not null and lower(p.city) = lower(${city}::text) and coalesce(ps.show_city, true)
              and p.author_is_minor = ${v.isMinor}::boolean) as s_city,
             (p.country_code is not null and p.country_code = ${country}::text) as s_country,
             (pr.languages && ${me?.languages ?? []}::text[]) as s_language,
             (cardinality(${feed.languages}::text[]) > 0 and pr.languages && ${feed.languages}::text[]) as s_feed_language,
             (cardinality(${games}::text[]) > 0
              and (lower(coalesce(p.title, '') || ' ' || coalesce(p.body, '')) like any(${gamePatterns}::text[]) or p.tags && ${games}::text[])) as s_game,
             exists (select 1 from public.friendships f where f.user_a = least(p.author_id, ${v.id}::uuid) and f.user_b = greatest(p.author_id, ${v.id}::uuid)) as s_friend,
             exists (select 1 from public.follows fo where fo.follower_id = ${v.id} and fo.followee_id = p.author_id) as s_following,
             (p.club_id is not null and exists (select 1 from public.club_members x where x.club_id = p.club_id and x.user_id = ${v.id} and x.status = 'active')) as s_club,
             (p.community_id is not null and exists (select 1 from public.community_members y where y.community_id = p.community_id and y.user_id = ${v.id} and y.status = 'active')) as s_community,
             ( (select count(*) from public.likes l join public.posts lp on lp.id = l.post_id
                 where l.user_id = ${v.id} and lp.author_id = p.author_id and l.created_at > now() - interval '60 days')
             + 2 * (select count(*) from public.comments cm join public.posts cp on cp.id = cm.post_id
                 where cm.author_id = ${v.id} and cp.author_id = p.author_id and cm.created_at > now() - interval '60 days') ) as s_creator,
             (p.like_count + 2 * p.comment_count + 1.5 * p.save_count + p.share_count) as s_engagement,
             coalesce(p.promoted_until > now(), false) as s_promoted,
             exists (select 1 from public.post_views pv where pv.user_id = ${v.id} and pv.post_id = p.id) as s_seen,
             (select count(*) from public.feed_feedback ff where ff.user_id = ${v.id} and ff.kind = 'not_interested'
                and ff.author_id = p.author_id and ff.created_at > now() - interval '90 days') as s_ni_creator,
             (select count(*) from public.feed_feedback ff where ff.user_id = ${v.id} and ff.kind = 'not_interested'
                and ff.category_id = p.category_id and ff.created_at > now() - interval '30 days') as s_ni_category,
             (select count(*) from public.feed_feedback ff where ff.user_id = ${v.id} and ff.kind = 'more_like_this'
                and ff.author_id = p.author_id and ff.created_at > now() - interval '90 days') as s_more_creator,
             (select count(*) from public.feed_feedback ff where ff.user_id = ${v.id} and ff.kind = 'more_like_this'
                and ff.category_id = p.category_id and ff.created_at > now() - interval '60 days') as s_more_category,
             i.name as category_name
        from public.posts p
        join public.members m on m.id = p.author_id
        join public.profiles pr on pr.user_id = p.author_id
        left join public.user_privacy_settings ps on ps.user_id = p.author_id
        left join public.interests i on i.id = p.category_id
       where ${visiblePostFilter(tx, v)}
         and p.author_id <> ${v.id}
         and p.status = 'active'
         and p.created_at <= ${opts.before}
         ${window}
         and not exists (select 1 from public.hidden_posts h where h.user_id = ${v.id} and h.post_id = p.id)
         and not exists (select 1 from public.feed_feedback lf where lf.user_id = ${v.id} and lf.kind = 'less_from_author' and lf.author_id = p.author_id)
         and not exists (select 1 from public.feed_feedback hc where hc.user_id = ${v.id} and hc.kind = 'hide_category' and hc.category_id = p.category_id)
         ${video}
         ${muted}
    ),
    scored as (
      select s.*,
             ( ${W.base}::float8
             + case when s_interest then ${W.interest}::float8 else 0 end
             + s_affinity * ${W.learnedAffinity}::float8
             + case when s_tag then ${W.tagMatch}::float8 else 0 end
             + case when s_city then ${W.sameCity}::float8 when s_country then ${W.sameCountry}::float8 else 0 end
             + case when s_language then ${W.sharedLanguage}::float8 else 0 end
             + case when s_feed_language then ${W.feedLanguage}::float8 else 0 end
             + case when s_game then ${W.favouriteGame}::float8 else 0 end
             + case when s_friend then ${W.friend}::float8 when s_following then ${W.following}::float8 else 0 end
             + case when s_club then ${W.clubMember}::float8 else 0 end
             + case when s_community then ${W.communityMember}::float8 else 0 end
             + ln(1 + s_creator) * ${W.creatorAffinity}::float8
             + ln(1 + s_engagement) * ${W.engagement}::float8
             + case when s_promoted then ${W.promoted}::float8 else 0 end
             + least(s_more_creator, 3) * ${W.moreLikeThisCreator}::float8
             + least(s_more_category, 3) * ${W.moreLikeThisCategory}::float8
             + case when s_seen then ${W.alreadySeen}::float8 else 0 end
             + least(s_ni_creator, 3) * ${W.notInterestedCreator}::float8
             + least(s_ni_category, 3) * ${W.notInterestedCategory}::float8
             ) * (${FRESH_FLOOR}::float8 + exp(-extract(epoch from (now() - s.created_at)) / (3600.0 * ${FRESH_HOURS}::float8))) as base_score
        from signals s
    ),
    diverse as (
      select sc.*,
             row_number() over (partition by sc.author_id order by sc.base_score desc, sc.created_at desc) as creator_rank,
             row_number() over (partition by coalesce(sc.category_id, sc.id::text) order by sc.base_score desc, sc.created_at desc) as category_rank
        from scored sc
    )
    select d.id,
           (case when d.base_score > 0
                 then d.base_score * power(${DIVERSITY.sameCreator}::float8, d.creator_rank - 1) * power(${DIVERSITY.sameCategory}::float8, least(d.category_rank - 1, 6))
                 else d.base_score end)::float8 as score,
           case
             when d.s_promoted then 'promoted'
             when d.s_friend then 'friend'
             when d.s_club then 'club'
             when d.s_community then 'community'
             when d.s_following then 'following'
             when d.s_more_category > 0 or d.s_more_creator > 0 then 'similar'
             when d.s_interest or d.s_affinity >= 3 or d.s_game then 'interest'
             when d.s_creator > 0 then 'creator'
             when d.s_city then 'nearby'
             when d.s_engagement >= 8 then 'popular'
             when d.s_language then 'language'
             else 'discover'
           end as reason,
           case when d.s_interest or d.s_affinity >= 3 then d.category_name end as detail
      from diverse d
     order by score desc, d.created_at desc, d.id
     limit ${opts.limit} offset ${opts.offset}`;
}

/** Ranked posts with their recommendation reasons attached. */
export async function forYouFeed(tx: Tx, v: Viewer, opts: { offset: number; limit: number; before: Date; kind?: FeedKind }): Promise<Post[]> {
  let ranked = await rankForYou(tx, v, opts);
  // Never an empty For you: when the last 90 days and the member's feed
  // preferences leave nothing, show older posts and every kind rather than a
  // blank page. Hidden posts, muted creators and hidden topics stay out.
  if (!ranked.length && opts.offset === 0) ranked = await rankForYou(tx, v, { ...opts, relaxed: true });
  if (!ranked.length) return [];
  const ids = ranked.map((r) => r.id);
  const posts = await selectPosts(tx, v, { where: tx`p.id = any(${ids}::uuid[])`, limit: ids.length });
  const byId = new Map(posts.map((p) => [p.id, p]));
  return ranked.flatMap((r) => {
    const p = byId.get(r.id);
    return p ? [{ ...p, recommendation: { kind: r.reason, detail: r.detail } }] : [];
  });
}

type FeedOpts = { offset: number; limit: number; before: Date; kind?: FeedKind };

/** What the member asked not to see: hidden posts, "less from" creators, hidden topics. */
function notMuted(tx: Tx, v: Viewer) {
  return tx`not exists (select 1 from public.hidden_posts h where h.user_id = ${v.id} and h.post_id = p.id)
    and not exists (select 1 from public.feed_feedback lf where lf.user_id = ${v.id} and lf.kind = 'less_from_author' and lf.author_id = p.author_id)
    and not exists (select 1 from public.feed_feedback hc where hc.user_id = ${v.id} and hc.kind = 'hide_category' and hc.category_id = p.category_id)`;
}

/**
 * "Nearby": posts from the member's city (the one on their profile), newest
 * first. A post's city is only used when its author shows their city on their
 * profile, so the tab can't reveal where someone lives who chose to hide it.
 * Only posts from the viewer's own age group: teens and adults never find each
 * other by location. Without a city on the profile there is nothing to match.
 */
export async function nearbyFeed(tx: Tx, v: Viewer, opts: FeedOpts): Promise<{ city: string | null; posts: Post[] }> {
  const [me] = await tx<{ city: string | null }[]>`select city from public.profiles where user_id = ${v.id}`;
  const city = me?.city?.trim() || null;
  if (!city) return { city: null, posts: [] };
  const posts = await selectPosts(tx, v, {
    where: tx`p.created_at <= ${opts.before}
              and p.author_id <> ${v.id}
              and p.status = 'active'
              and p.city is not null and lower(p.city) = lower(${city})
              and coalesce(ps.show_city, true)
              and p.author_is_minor = ${v.isMinor}::boolean
              and ${notMuted(tx, v)}
              ${kindFilter(tx, opts.kind)}`,
    orderBy: tx`p.created_at desc, p.id`,
    limit: opts.limit,
    offset: opts.offset,
  });
  return { city, posts };
}

/** Trending window and how fast a post cools down (hours, gravity). */
export const TRENDING = { days: 7, gravity: 1.5, offsetHours: 2 } as const;

/**
 * "Trending": what people engage with most right now: likes, comments, saves
 * and shares from the last 7 days, divided by age (posts cool down over time).
 * Posts nobody has engaged with never trend. Ranked against the fixed
 * snapshot time, so pages stay stable while scrolling.
 */
export async function trendingFeed(tx: Tx, v: Viewer, opts: FeedOpts): Promise<Post[]> {
  const engagement = tx`(p.like_count + 2 * p.comment_count + 1.5 * p.save_count + p.share_count)`;
  const posts = await selectPosts(tx, v, {
    where: tx`p.created_at <= ${opts.before}
              and p.created_at > ${opts.before}::timestamptz - make_interval(days => ${TRENDING.days}::int)
              and p.status = 'active'
              and ${engagement} > 0
              and ${notMuted(tx, v)}
              ${kindFilter(tx, opts.kind)}`,
    orderBy: tx`${engagement}::float8 / power(extract(epoch from (${opts.before}::timestamptz - p.created_at))::float8 / 3600.0 + ${TRENDING.offsetHours}::float8, ${TRENDING.gravity}::float8) desc, p.created_at desc, p.id`,
    limit: opts.limit,
    offset: opts.offset,
  });
  return posts.map((p) => ({ ...p, recommendation: { kind: "popular" as const, detail: null } }));
}

/**
 * The kinds of posts a member switched off in Settings → Feed. Only on the
 * mixed feed: picking the Videos or Questions tab still shows those.
 */
function feedExclusions(tx: Tx, kind: FeedKind | undefined, show: Record<FeedShowKey, boolean>) {
  if (kind && kind !== "all") return tx``;
  const hasVideo = tx`exists (select 1 from public.post_media fpm join public.media fmd on fmd.id = fpm.media_id where fpm.post_id = p.id and fmd.kind = 'video')`;
  const parts = [
    !show.videos && tx`and not ${hasVideo}`,
    !show.posts && tx`and not (p.type in ('text', 'photo') and not ${hasVideo})`,
    !show.questions && tx`and p.type <> 'question'`,
    !show.teammates && tx`and p.type <> all(${TEAM_POST_TYPES}::text[])`,
    !show.communities && tx`and p.club_id is null and p.community_id is null and p.type not in ('club_announcement', 'community_announcement')`,
    !show.friendship && tx`and not (pr.goals @> array['find_friends']::text[] and p.type in ('text', 'photo', 'video'))`,
    !show.gaming && tx`and coalesce(p.category_id, '') <> all(${GAMING_INTERESTS}::text[])`,
  ].filter((x) => x !== false);
  return parts.reduce((all, part) => tx`${all} ${part}`, tx``);
}
