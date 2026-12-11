import "server-only";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { selectPosts, viewerOf } from "./posts";
import { clubSelect, toClub, communitySelect, toCommunity, eventSelect, eventVisible, toEvent, type ClubRow, type CommunityRow, type EventRow } from "./groups";
import { mediaUrl } from "./storage";
import type { CommunitySummary, Discover, SuggestedPerson } from "@/lib/types";

type PersonRow = {
  id: string; nickname: string; display_name: string | null; avatar_id: string | null; bio: string; city: string | null;
  mutual: number; shared: string[]; shared_names: string[]; same_city: boolean; following: boolean;
};

/**
 * The discovery areas next to the feed. Every list comes from stored data and
 * follows the same rules as the screen it links to; an area with nothing real
 * to show is simply empty.
 *
 *  • People you may know: mutual friends, shared interests and the same city,
 *    within the member's age group, never invisible / blocked / already
 *    connected / recently skipped members or people who don't take requests
 *  • Recommended clubs: verified, active clubs the member hasn't joined, in
 *    their interests or city
 *  • Near you: upcoming events in the member's city in the next 30 days
 *  • Popular discussions: the most-discussed visible posts of the last 7 days
 */
export async function discover(tx: Tx, user: SessionUser): Promise<Discover> {
  const [me] = await tx<{ city: string | null }[]>`select city from public.profiles where user_id = ${user.id}`;
  const city = me?.city ?? null;

  const people: SuggestedPerson[] = user.needsGuardian
    ? []
    : (
        await tx<PersonRow[]>`
          select * from (
            select pr.user_id as id, pr.nickname, pr.display_name, pr.avatar_id, pr.bio,
                   case when coalesce(ps.show_city, true) then pr.city end as city,
                   (select count(*)::int from public.friendships f1
                      join public.friendships f2 on (case when f1.user_a = ${user.id} then f1.user_b else f1.user_a end)
                                                  = (case when f2.user_a = pr.user_id then f2.user_b else f2.user_a end)
                     where ${user.id} in (f1.user_a, f1.user_b) and pr.user_id in (f2.user_a, f2.user_b)) as mutual,
                   coalesce((select array_agg(ui.interest_id order by i.sort_order) from public.user_interests ui join public.interests i on i.id = ui.interest_id
                              where ui.user_id = pr.user_id
                                and ui.interest_id in (select interest_id from public.user_interests where user_id = ${user.id})), '{}') as shared,
                   coalesce((select array_agg(i.name order by i.sort_order) from public.user_interests ui join public.interests i on i.id = ui.interest_id
                              where ui.user_id = pr.user_id
                                and ui.interest_id in (select interest_id from public.user_interests where user_id = ${user.id})), '{}') as shared_names,
                   (${city}::text is not null and coalesce(ps.show_city, true) and lower(pr.city) = lower(${city}::text)) as same_city,
                   exists (select 1 from public.follows fo where fo.follower_id = ${user.id} and fo.followee_id = pr.user_id) as following,
                   coalesce(ps.friend_requests_from, 'everyone') as requests_from,
                   m.last_active_at
              from public.profiles pr
              join public.members m on m.id = pr.user_id
              left join public.user_privacy_settings ps on ps.user_id = pr.user_id
             where pr.user_id <> ${user.id}
               and pr.onboarding_completed_at is not null
               and m.status = 'active' and not m.needs_guardian
               and m.is_minor = ${user.isMinor}
               and not coalesce(ps.invisible, false)
               and coalesce(ps.profile_visibility, 'everyone') = 'everyone'
               and coalesce(ps.friend_requests_from, 'everyone') <> 'nobody'
               and not exists (select 1 from public.friendships f where f.user_a = least(pr.user_id, ${user.id}::uuid) and f.user_b = greatest(pr.user_id, ${user.id}::uuid))
               and not exists (select 1 from public.friend_requests r where r.status = 'pending'
                                and ((r.from_user = ${user.id} and r.to_user = pr.user_id) or (r.from_user = pr.user_id and r.to_user = ${user.id})))
               and not exists (select 1 from public.blocks b where (b.blocker_id = ${user.id} and b.blocked_id = pr.user_id) or (b.blocker_id = pr.user_id and b.blocked_id = ${user.id}))
               and not exists (select 1 from public.friend_search_actions a where a.user_id = ${user.id} and a.target_id = pr.user_id
                                and (a.action = 'request' or a.created_at > now() - interval '30 days'))
          ) c
          where (c.requests_from <> 'friends_of_friends' or c.mutual > 0)
            -- Something real in common: never a random stranger.
            and (c.mutual > 0 or cardinality(c.shared) > 0 or c.same_city)
          order by least(c.mutual, 5) * 3 + cardinality(c.shared) * 2 + (case when c.same_city then 2 else 0 end)
                   + (case when c.last_active_at > now() - interval '7 days' then 1 else 0 end) desc,
                   c.last_active_at desc
          limit 6`
      ).map((r) => ({
        id: r.id,
        nickname: r.nickname,
        displayName: r.display_name,
        avatarUrl: mediaUrl(r.avatar_id),
        bio: r.bio,
        city: r.city,
        sharedInterests: r.shared.length,
        mutualFriends: r.mutual,
        isFriend: false,
        following: r.following,
        reason:
          r.mutual > 0
            ? `${r.mutual} mutual ${r.mutual === 1 ? "friend" : "friends"}`
            : r.shared_names.length
              ? `Also into ${r.shared_names.slice(0, 2).join(" and ")}`
              : `Also in ${r.city}`,
      }));

  const clubs = (
    await tx<ClubRow[]>`
      ${clubSelect(tx, user.id)}
       where cl.status = 'verified' and cl.plan_active
         and cm.user_id is null and cl.owner_id <> ${user.id}
         and (cl.category_id in (select interest_id from public.user_interests where user_id = ${user.id})
              or (${city}::text is not null and lower(cl.city) = lower(${city}::text)))
       order by (cl.category_id in (select interest_id from public.user_interests where user_id = ${user.id})
                 and ${city}::text is not null and lower(cl.city) = lower(${city}::text)) desc,
                (${city}::text is not null and lower(cl.city) = lower(${city}::text)) desc,
                cl.member_count desc, cl.created_at desc
       limit 4`
  ).map(toClub);

  const events = city
    ? (
        await tx<EventRow[]>`
          ${eventSelect(tx, user.id)}
           where ${eventVisible(tx, user)}
             and e.status = 'scheduled'
             and e.starts_at > now() and e.starts_at < now() + interval '30 days'
             and lower(e.city) = lower(${city})
           order by (e.category_id in (select interest_id from public.user_interests where user_id = ${user.id})) desc nulls last,
                    e.starts_at asc
           limit 4`
      ).map((r) => toEvent(r, user))
    : [];

  const discussions = await selectPosts(tx, viewerOf(user), {
    where: tx`p.status = 'active'
              and p.created_at > now() - interval '7 days'
              and p.comment_count > 0
              and not exists (select 1 from public.hidden_posts h where h.user_id = ${user.id} and h.post_id = p.id)
              and not exists (select 1 from public.feed_feedback lf where lf.user_id = ${user.id} and lf.kind in ('less_from_author') and lf.author_id = p.author_id)`,
    orderBy: tx`(p.comment_count * 3 + p.like_count + p.share_count)::float8
                  / power(extract(epoch from now() - p.created_at) / 3600.0 + 2, 0.5) desc, p.created_at desc`,
    limit: 4,
  });

  return { people, clubs, events, discussions, city };
}

/**
 * Communities to start with (onboarding): active communities in the member's
 * interests that they can join under the age policy and haven't joined yet,
 * the biggest first. Only real topic matches; nothing when none fit.
 */
export async function starterCommunities(tx: Tx, user: SessionUser): Promise<CommunitySummary[]> {
  const rows = await tx<CommunityRow[]>`
    ${communitySelect(tx, user.id)}
     where c.status = 'active'
       and cm.user_id is null
       and c.category_id in (select interest_id from public.user_interests where user_id = ${user.id})
       and (c.age_policy = 'all_ages' or (c.age_policy = 'adults_only' and ${!user.isMinor}) or (c.age_policy = 'minors_only' and ${user.isMinor}))
     order by c.member_count desc, c.created_at desc
     limit 4`;
  return rows.map(toCommunity);
}
