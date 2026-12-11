import "server-only";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { notify } from "./notify";
import { mediaUrl } from "./storage";
import { eventSelect, eventVisible, type EventRow } from "./groups";
import { badRequest, forbidden, notFound } from "./errors";

/**
 * Invitations: a member invites friends to a community, club or event they
 * belong to (or, for events, can see). Rules:
 *   • only friends, only the same age group, never across a block;
 *   • the inviter learns nothing they couldn't see anyway: membership is shown
 *     for groups they're in, but event registrations only to organisers;
 *   • an invitation from an owner/moderator (community) or owner/manager (club)
 *     approves a pending request, and lets the friend join a private group or
 *     a club that reviews members without a separate approval;
 *   • each friend is notified once per inviter and target.
 */
export type InviteTargetType = "community" | "club" | "event";
export type InviteState = "available" | "invited" | "member" | "pending" | "unavailable";
export type InviteFriend = { id: string; nickname: string; displayName: string | null; avatarUrl: string | null; state: InviteState };

type Target = {
  type: InviteTargetType;
  id: string;
  name: string;
  slug: string | null;
  /** Owner/moderator (community) or owner/manager (club): their invitations approve. */
  canApprove: boolean;
  /** Joining normally needs approval (private community, club that reviews members). */
  reviewed: boolean;
  /** Event organisers see who is registered. */
  organiser: boolean;
  /** Community of an event in a private community: invitees must belong to it. */
  privateCommunityId: string | null;
};

async function loadTarget(tx: Tx, user: SessionUser, type: InviteTargetType, id: string): Promise<Target> {
  if (type === "community") {
    const [c] = await tx<{ id: string; name: string; slug: string; status: string; visibility: string; role: string | null; my_status: string | null }[]>`
      select c.id, c.name, c.slug, c.status, c.visibility, cm.role, cm.status as my_status
        from public.communities c
        left join public.community_members cm on cm.community_id = c.id and cm.user_id = ${user.id}
       where c.id = ${id}`;
    if (!c || c.status !== "active") throw notFound("Community not found.");
    if (c.my_status !== "active") throw forbidden("Join the community to invite friends.");
    return { type, id: c.id, name: c.name, slug: c.slug, canApprove: c.role === "owner" || c.role === "moderator", reviewed: c.visibility === "private", organiser: false, privateCommunityId: null };
  }
  if (type === "club") {
    const [c] = await tx<{ id: string; name: string; slug: string; status: string; plan_active: boolean; membership_mode: string; role: string | null; my_status: string | null }[]>`
      select cl.id, cl.name, cl.slug, cl.status, cl.plan_active, cl.membership_mode, cm.role, cm.status as my_status
        from public.clubs cl
        left join public.club_members cm on cm.club_id = cl.id and cm.user_id = ${user.id}
       where cl.id = ${id}`;
    if (!c || c.status !== "verified" || !c.plan_active) throw notFound("This club is not open for members right now.");
    if (c.my_status !== "active") throw forbidden("Join the club to invite friends.");
    return { type, id: c.id, name: c.name, slug: c.slug, canApprove: c.role === "owner" || c.role === "manager", reviewed: c.membership_mode === "approval", organiser: false, privateCommunityId: null };
  }
  const [e] = await tx<(EventRow & { community_visibility: string | null })[]>`
    select x.*, co2.visibility as community_visibility
      from (${eventSelect(tx, user.id)} where e.id = ${id} and ${eventVisible(tx, user)}) x
      left join public.communities co2 on co2.id = x.community_id`;
  if (!e) throw notFound("Event not found.");
  if (e.status !== "scheduled" || e.starts_at.getTime() < Date.now()) throw badRequest("This event is no longer open.");
  return {
    type,
    id: e.id,
    name: e.title,
    slug: null,
    canApprove: false,
    reviewed: false,
    organiser: e.can_manage,
    privateCommunityId: e.community_id && e.community_visibility === "private" ? e.community_id : null,
  };
}

type FriendRow = { id: string; nickname: string; display_name: string | null; avatar_id: string | null; invited: boolean; status: string | null; in_group: boolean };

/** The inviter's friends (same age group, active, no block either way) with their membership of the target. */
async function friendsFor(tx: Tx, user: SessionUser, t: Target, only: string[] | null): Promise<FriendRow[]> {
  const status =
    t.type === "community" ? tx`(select cm.status from public.community_members cm where cm.community_id = ${t.id} and cm.user_id = pr.user_id)`
    : t.type === "club" ? tx`(select cm.status from public.club_members cm where cm.club_id = ${t.id} and cm.user_id = pr.user_id)`
    : tx`(select 'active' from public.event_participants p where p.event_id = ${t.id} and p.user_id = pr.user_id and p.status = 'registered')`;
  const inGroup = t.privateCommunityId
    ? tx`exists (select 1 from public.community_members cm where cm.community_id = ${t.privateCommunityId} and cm.user_id = pr.user_id and cm.status = 'active')`
    : tx`true`;
  return tx<FriendRow[]>`
    select pr.user_id as id, pr.nickname, pr.display_name, pr.avatar_id,
           exists (select 1 from public.invites i
                    where i.target_type = ${t.type} and i.target_id = ${t.id} and i.inviter_id = ${user.id} and i.invitee_id = pr.user_id) as invited,
           ${status} as status,
           ${inGroup} as in_group
      from public.friendships f
      join public.profiles pr on pr.user_id = case when f.user_a = ${user.id} then f.user_b else f.user_a end
      join public.members m on m.id = pr.user_id
     where ${user.id} in (f.user_a, f.user_b)
       and m.status = 'active'
       and m.is_minor = ${user.isMinor}
       and not app.is_blocked_between(${user.id}, pr.user_id)
       and (${only === null} or pr.user_id = any(${only ?? []}::uuid[]))
     order by lower(pr.nickname)
     limit 500`;
}

/** What the inviter is shown for one friend. */
function stateOf(t: Target, f: FriendRow): InviteState {
  if (!f.in_group) return "unavailable";
  if (f.status === "active") return t.type === "event" && !t.organiser ? (f.invited ? "invited" : "available") : "member";
  if (f.status === "banned") return t.canApprove ? "unavailable" : f.invited ? "invited" : "available";
  if (f.status === "pending" && t.canApprove) return "pending";
  return f.invited ? "invited" : "available";
}

export async function inviteCandidates(tx: Tx, user: SessionUser, type: InviteTargetType, id: string) {
  const t = await loadTarget(tx, user, type, id);
  const rows = await friendsFor(tx, user, t, null);
  return {
    target: { type: t.type, id: t.id, name: t.name, canApprove: t.canApprove, skipsApproval: t.canApprove && t.reviewed },
    friends: rows.map((f): InviteFriend => ({ id: f.id, nickname: f.nickname, displayName: f.display_name, avatarUrl: mediaUrl(f.avatar_id), state: stateOf(t, f) })),
  };
}

/**
 * Sends invitations. Returns how many friends were invited, and the pending
 * club requests this invitation approves (club memberships are updated by the
 * caller as the system, because row security lets only owners change them).
 */
export async function sendInvites(tx: Tx, user: SessionUser, type: InviteTargetType, id: string, userIds: string[]) {
  const t = await loadTarget(tx, user, type, id);
  const ids = [...new Set(userIds)];
  const rows = await friendsFor(tx, user, t, ids);
  if (rows.length !== ids.length) throw badRequest("You can only invite your friends.");
  let sent = 0;
  const approveClub: string[] = [];
  const data = t.type === "event" ? { targetType: t.type, title: t.name } : { targetType: t.type, name: t.name, slug: t.slug };
  for (const f of rows) {
    const state = stateOf(t, f);
    if (state === "invited" || state === "member" || state === "unavailable") continue;
    const [row] = await tx`
      insert into public.invites (target_type, target_id, inviter_id, invitee_id)
      values (${t.type}, ${t.id}, ${user.id}, ${f.id})
      on conflict do nothing returning 1`;
    if (!row) continue;
    sent++;
    if (state === "pending") {
      // An owner or moderator inviting someone who already asked: that's an approval.
      if (t.type === "community") {
        await tx`update public.community_members set status = 'active', joined_at = now() where community_id = ${t.id} and user_id = ${f.id} and status = 'pending'`;
        await notify(tx, { userId: f.id, type: "community_approved", actorId: user.id, entityType: "community", entityId: t.id, data: { name: t.name, slug: t.slug } });
      } else {
        approveClub.push(f.id);
      }
      continue;
    }
    // Registered already, or banned: recorded, but nobody is told anything.
    if (f.status === "active" || f.status === "banned") continue;
    await notify(tx, { userId: f.id, type: "invite", actorId: user.id, entityType: t.type, entityId: t.id, data });
  }
  return { sent, approveClub, target: t };
}

/** True if an owner/moderator (community) or owner/manager (club) who is still in that role invited this member. */
export async function invitedByStaff(tx: Tx, userId: string, type: "community" | "club", targetId: string): Promise<boolean> {
  const [r] =
    type === "community"
      ? await tx`
          select 1 from public.invites i
            join public.community_members cm on cm.community_id = i.target_id and cm.user_id = i.inviter_id
           where i.target_type = 'community' and i.target_id = ${targetId} and i.invitee_id = ${userId}
             and cm.status = 'active' and cm.role in ('owner', 'moderator')
           limit 1`
      : await tx`
          select 1 from public.invites i
            join public.club_members cm on cm.club_id = i.target_id and cm.user_id = i.inviter_id
           where i.target_type = 'club' and i.target_id = ${targetId} and i.invitee_id = ${userId}
             and cm.status = 'active' and cm.role in ('owner', 'manager')
           limit 1`;
  return !!r;
}
