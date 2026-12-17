import "server-only";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { pairInfo, friendRequestBlocker, directMessageBlocker } from "./safety";
import { mediaUrl } from "./storage";
import { badRequest, forbidden } from "./errors";
import { isOnlineHere } from "./realtime";
import { equippedFor } from "./shop";
import type { Profile, Interest } from "@/lib/types";
import { bioLimit, interestLimit, hasProfileExtras, type Plan } from "@/lib/constants";

export async function getProfile(tx: Tx, viewer: SessionUser, nickname: string): Promise<Profile | null> {
  const [row] = await tx<
    {
      id: string; nickname: string; display_name: string | null; avatar_id: string | null; cover_id: string | null; accent: string | null; bio: string;
      city: string | null; country_code: string | null; languages: string[]; goals: string[]; pinned_post_id: string | null;
      plan: Plan; role: Profile["role"]; age: number; created_at: Date; last_active_at: Date; status: string;
    }[]
  >`
    select pr.user_id as id, pr.nickname, pr.display_name, pr.avatar_id, pr.cover_id, pr.accent, pr.bio, pr.city, pr.country_code,
           pr.languages, pr.goals, pr.pinned_post_id, m.plan, m.role, m.age, m.created_at, m.last_active_at, m.status
      from public.profiles pr join public.members m on m.id = pr.user_id
     where lower(pr.nickname) = lower(${nickname}) and pr.onboarding_completed_at is not null`;
  if (!row || row.status === "banned" || row.status === "deleted") return null;
  const isMe = row.id === viewer.id;
  const pair = isMe ? null : await pairInfo(tx, viewer, row.id);
  if (pair?.blockedMe) return null;

  const restricted =
    !isMe &&
    !!pair &&
    (pair.blockedByMe ||
      (pair.targetIsMinor && !pair.sameAgeGroup) ||
      pair.privacy.profile_visibility === "only_me" ||
      (pair.privacy.profile_visibility === "friends" && !pair.isFriend));

  const interests = restricted
    ? []
    : await tx<Interest[]>`
        select i.id, i.name, i.icon, i.color from public.user_interests ui join public.interests i on i.id = ui.interest_id
         where ui.user_id = ${row.id} order by i.sort_order`;
  const [counts] = await tx<{ posts: number; friends: number; followers: number; following: number }[]>`
    select (select count(*)::int from public.posts where author_id = ${row.id} and status <> 'removed') as posts,
           (select count(*)::int from public.friendships where ${row.id} in (user_a, user_b)) as friends,
           (select count(*)::int from public.follows where followee_id = ${row.id}) as followers,
           (select count(*)::int from public.follows where follower_id = ${row.id}) as following`;

  // Clubs and upcoming events say where someone will be: only within the same
  // age group, and only as far as the member allows (Settings → Privacy).
  const section = (v: "everyone" | "friends" | "only_me") =>
    isMe || (!restricted && !!pair && pair.sameAgeGroup && (v === "everyone" || (v === "friends" && pair.isFriend)));
  const showCity = isMe || (!restricted && pair!.privacy.show_city);
  const showAge = isMe || (!restricted && pair!.privacy.show_age && pair!.sameAgeGroup);
  const extras = hasProfileExtras(row.plan);
  return {
    id: row.id,
    nickname: row.nickname,
    displayName: row.display_name,
    avatarUrl: mediaUrl(row.avatar_id),
    coverUrl: extras && !restricted ? mediaUrl(row.cover_id) : null,
    accent: extras ? row.accent : null,
    bio: restricted ? "" : row.bio,
    city: showCity ? row.city : null,
    countryCode: restricted ? null : row.country_code,
    languages: restricted ? [] : row.languages,
    goals: restricted ? [] : row.goals,
    interests,
    age: showAge ? row.age : null,
    plan: row.plan,
    role: row.role,
    joinedAt: row.created_at.toISOString(),
    restricted,
    sections: { clubs: section(pair?.privacy.clubs_visibility ?? "only_me"), events: section(pair?.privacy.events_visibility ?? "only_me") },
    pinnedPostId: extras && !restricted ? row.pinned_post_id : null,
    counts,
    equipped: restricted ? {} : ((await equippedFor(tx, [row.id]))[row.id] ?? {}),
    online: isMe ? true : pair && !restricted && pair.privacy.show_online && pair.isFriend ? Date.now() - row.last_active_at.getTime() < 10 * 60_000 || isOnlineHere(row.id) : null,
    relation: {
      isMe,
      isFriend: pair?.isFriend ?? false,
      following: pair?.following ?? false,
      followsMe: pair?.followsMe ?? false,
      request: pair?.request ?? null,
      blockedByMe: pair?.blockedByMe ?? false,
      canRequest: !isMe && !!pair && friendRequestBlocker(viewer, row.id, pair) === null && !pair.request,
      canMessage: !isMe && !!pair && directMessageBlocker(viewer, row.id, pair) === null,
      sameAgeGroup: pair?.sameAgeGroup ?? true,
    },
  };
}

export async function setInterests(tx: Tx, userId: string, plan: Plan, ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length > interestLimit(plan)) {
    throw forbidden(`Your plan allows up to ${interestLimit(plan)} interests. TOGETHER PREMIUM allows ${interestLimit("premium")}.`);
  }
  const valid = await tx<{ id: string }[]>`select id from public.interests where id = any(${unique}::text[]) and active`;
  if (valid.length !== unique.length) throw badRequest("Some interests don't exist.", { interests: "Unknown interest" });
  await tx`delete from public.user_interests where user_id = ${userId} and interest_id <> all(${unique}::text[])`;
  if (unique.length) {
    await tx`
      insert into public.user_interests (user_id, interest_id)
      select ${userId}, unnest(${unique}::text[])
      on conflict do nothing`;
  }
}

export function checkBio(plan: Plan, bio: string) {
  if (bio.length > bioLimit(plan)) {
    throw badRequest(`Your bio can be up to ${bioLimit(plan)} characters${plan === "free" ? ` (${bioLimit("premium")} with TOGETHER PREMIUM)` : ""}.`, { bio: "Too long" });
  }
}

/** Confirms a media id belongs to the member and was uploaded for this purpose. */
export async function assertOwnMedia(tx: Tx, userId: string, mediaId: string, purposes: string[]) {
  const [m] = await tx`select 1 from public.media where id = ${mediaId} and owner_id = ${userId} and purpose = any(${purposes}::text[])`;
  if (!m) throw badRequest("That file was not found. Please upload it again.");
}
