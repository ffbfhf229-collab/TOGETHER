import "server-only";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { forbidden } from "./errors";

/**
 * Contact rules between members. The central safety rule: adults and minors
 * (under 18) never meet through TOGETHER's discovery features: no friend
 * requests, no direct messages, no team applications across the two groups.
 */

export type Pair = {
  isFriend: boolean;
  following: boolean;
  followsMe: boolean;
  blockedByMe: boolean;
  blockedMe: boolean;
  request: { id: string; direction: "outgoing" | "incoming" } | null;
  sameAgeGroup: boolean;
  targetIsMinor: boolean;
  targetStatus: string;
  targetNeedsGuardian: boolean;
  acceptedApplication: boolean;
  privacy: {
    friend_requests_from: "everyone" | "friends_of_friends" | "nobody";
    profile_visibility: "everyone" | "friends" | "only_me";
    clubs_visibility: "everyone" | "friends" | "only_me";
    events_visibility: "everyone" | "friends" | "only_me";
    messages_from: "friends" | "nobody";
    invisible: boolean;
    show_city: boolean;
    show_age: boolean;
    show_online: boolean;
  };
  mutualFriends: number;
};

export async function pairInfo(tx: Tx, viewer: SessionUser, targetId: string): Promise<Pair | null> {
  const [r] = await tx<
    (Omit<Pair, "request" | "privacy"> & {
      req_id: string | null;
      req_from: string | null;
      friend_requests_from: Pair["privacy"]["friend_requests_from"];
      profile_visibility: Pair["privacy"]["profile_visibility"];
      clubs_visibility: Pair["privacy"]["clubs_visibility"];
      events_visibility: Pair["privacy"]["events_visibility"];
      messages_from: Pair["privacy"]["messages_from"];
      invisible: boolean;
      show_city: boolean;
      show_age: boolean;
      show_online: boolean;
    })[]
  >`
    select
      exists (select 1 from public.friendships f where f.user_a = least(${viewer.id}::uuid, m.id) and f.user_b = greatest(${viewer.id}::uuid, m.id)) as "isFriend",
      exists (select 1 from public.follows f where f.follower_id = ${viewer.id} and f.followee_id = m.id) as following,
      exists (select 1 from public.follows f where f.follower_id = m.id and f.followee_id = ${viewer.id}) as "followsMe",
      exists (select 1 from public.blocks b where b.blocker_id = ${viewer.id} and b.blocked_id = m.id) as "blockedByMe",
      exists (select 1 from public.blocks b where b.blocker_id = m.id and b.blocked_id = ${viewer.id}) as "blockedMe",
      (m.is_minor = ${viewer.isMinor}) as "sameAgeGroup",
      m.is_minor as "targetIsMinor",
      m.status as "targetStatus",
      m.needs_guardian as "targetNeedsGuardian",
      exists (select 1 from public.post_applications a join public.posts p on p.id = a.post_id
               where a.status = 'accepted'
                 and ((a.applicant_id = ${viewer.id} and p.author_id = m.id) or (a.applicant_id = m.id and p.author_id = ${viewer.id}))) as "acceptedApplication",
      (select count(*)::int from public.friendships f1
         join public.friendships f2 on (case when f1.user_a = ${viewer.id} then f1.user_b else f1.user_a end)
                                     = (case when f2.user_a = m.id then f2.user_b else f2.user_a end)
        where ${viewer.id} in (f1.user_a, f1.user_b) and m.id in (f2.user_a, f2.user_b)) as "mutualFriends",
      fr.id as req_id, fr.from_user as req_from,
      coalesce(ps.friend_requests_from, 'everyone') as friend_requests_from,
      coalesce(ps.profile_visibility, 'everyone') as profile_visibility,
      coalesce(ps.clubs_visibility, 'friends') as clubs_visibility,
      coalesce(ps.events_visibility, 'friends') as events_visibility,
      coalesce(ps.messages_from, 'friends') as messages_from,
      coalesce(ps.invisible, false) as invisible,
      coalesce(ps.show_city, true) as show_city,
      coalesce(ps.show_age, true) as show_age,
      coalesce(ps.show_online, true) as show_online
    from public.members m
    left join public.user_privacy_settings ps on ps.user_id = m.id
    left join public.friend_requests fr on fr.status = 'pending'
         and ((fr.from_user = ${viewer.id} and fr.to_user = m.id) or (fr.from_user = m.id and fr.to_user = ${viewer.id}))
    where m.id = ${targetId}`;
  if (!r) return null;
  return {
    isFriend: r.isFriend,
    following: r.following,
    followsMe: r.followsMe,
    blockedByMe: r.blockedByMe,
    blockedMe: r.blockedMe,
    sameAgeGroup: r.sameAgeGroup,
    targetIsMinor: r.targetIsMinor,
    targetStatus: r.targetStatus,
    targetNeedsGuardian: r.targetNeedsGuardian,
    acceptedApplication: r.acceptedApplication,
    mutualFriends: r.mutualFriends,
    request: r.req_id ? { id: r.req_id, direction: r.req_from === viewer.id ? "outgoing" : "incoming" } : null,
    privacy: {
      friend_requests_from: r.friend_requests_from,
      profile_visibility: r.profile_visibility,
      clubs_visibility: r.clubs_visibility,
      events_visibility: r.events_visibility,
      messages_from: r.messages_from,
      invisible: r.invisible,
      show_city: r.show_city,
      show_age: r.show_age,
      show_online: r.show_online,
    },
  };
}

/** Why a friend request is not possible (null = it is). */
export function friendRequestBlocker(viewer: SessionUser, targetId: string, p: Pair): string | null {
  if (viewer.id === targetId) return "That's you.";
  if (viewer.needsGuardian) return "Your parent or guardian needs to confirm your account first.";
  if (p.blockedByMe) return "Unblock this member first.";
  if (p.blockedMe || p.targetStatus !== "active") return "You can't send a request to this member.";
  if (!p.sameAgeGroup) return "For safety, adults and members under 18 can't connect on TOGETHER.";
  if (p.targetNeedsGuardian) return "This member can't receive requests yet.";
  if (p.isFriend) return "You're already friends.";
  if (p.request?.direction === "outgoing") return "Request already sent.";
  if (p.request?.direction === "incoming") return null;
  if (p.privacy.friend_requests_from === "nobody") return "This member doesn't accept friend requests.";
  if (p.privacy.friend_requests_from === "friends_of_friends" && p.mutualFriends === 0) {
    return "This member only accepts requests from friends of friends.";
  }
  return null;
}

/** Direct messages need mutual consent: friendship or an accepted team application. */
export function directMessageBlocker(viewer: SessionUser, targetId: string, p: Pair): string | null {
  if (viewer.id === targetId) return "That's you.";
  if (viewer.needsGuardian || p.targetNeedsGuardian) return "Messaging needs a parent's or guardian's consent first.";
  if (p.blockedByMe) return "Unblock this member to message them.";
  if (p.blockedMe || p.targetStatus === "banned" || p.targetStatus === "deleted") return "You can't message this member.";
  if (!p.sameAgeGroup) return "For safety, adults and members under 18 can't message each other.";
  if (!p.isFriend && !p.acceptedApplication) return "You can message members after they accept your friend request.";
  if (p.privacy.messages_from === "nobody") return "This member doesn't accept new messages.";
  return null;
}

export function assertCan(blocker: string | null) {
  if (blocker) throw forbidden(blocker);
}

/** Members whose consent is pending can only browse. */
export function canUseSocial(user: SessionUser) {
  return !user.needsGuardian && user.status === "active";
}
