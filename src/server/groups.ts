import "server-only";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { mediaUrl } from "./storage";
import { forbidden } from "./errors";
import { isStaff } from "./auth";
import type { ClubSummary, CommunitySummary, EventItem, Interest } from "@/lib/types";
import type { AgePolicy, ClubStatus } from "@/lib/constants";

/** URL slug from a name, made unique with a short suffix when needed. */
export async function uniqueSlug(tx: Tx, table: "clubs" | "communities", name: string): Promise<string> {
  const base =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "group";
  const padded = base.length < 3 ? `${base}-${table === "clubs" ? "club" : "community"}` : base;
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? padded : `${padded}-${Math.random().toString(36).slice(2, 6)}`;
    const [taken] = table === "clubs"
      ? await tx`select 1 from public.clubs where slug = ${slug}`
      : await tx`select 1 from public.communities where slug = ${slug}`;
    if (!taken) return slug;
  }
  return `${padded}-${Date.now().toString(36)}`;
}

/** Whether the member's age group may join something with this age policy. */
export function agePolicyAllows(policy: AgePolicy, user: SessionUser) {
  if (policy === "adults_only") return !user.isMinor;
  if (policy === "minors_only") return user.isMinor;
  return true;
}

export function assertAgePolicy(policy: AgePolicy, user: SessionUser) {
  if (!agePolicyAllows(policy, user)) {
    throw forbidden(policy === "adults_only" ? "This is for members aged 18 and over." : "This is for members aged 13 to 17.");
  }
}

type CommunityRow = {
  id: string; slug: string; name: string; description: string; avatar_id: string | null; visibility: "public" | "private";
  age_policy: AgePolicy; member_count: number; status: "active" | "suspended"; my_role: CommunitySummary["myRole"];
  my_status: CommunitySummary["myStatus"]; activity_type: "online" | "offline" | "hybrid"; language: string | null;
  country_code: string | null; city: string | null; city_id: number | null; schedule: CommunitySummary["schedule"]; post_policy: "members" | "moderators";
  cat_id: string | null; cat_name: string | null; cat_icon: string | null; cat_color: string | null;
};

export const toCommunity = (r: CommunityRow): CommunitySummary => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  description: r.description,
  avatarUrl: mediaUrl(r.avatar_id),
  category: r.cat_id ? { id: r.cat_id, name: r.cat_name!, icon: r.cat_icon!, color: r.cat_color! } : null,
  visibility: r.visibility,
  agePolicy: r.age_policy,
  memberCount: r.member_count,
  status: r.status,
  myRole: r.my_status === "active" ? r.my_role : null,
  myStatus: r.my_status,
  activityType: r.activity_type,
  language: r.language,
  countryCode: r.country_code,
  city: r.city,
  cityId: r.city_id,
  schedule: r.schedule,
  postPolicy: r.post_policy,
});

export function communitySelect(tx: Tx, userId: string) {
  return tx`
    select c.id, c.slug, c.name, c.description, c.avatar_id, c.visibility, c.age_policy, c.member_count, c.status,
           c.activity_type, c.language, c.country_code, c.city, c.city_id, c.schedule, c.post_policy,
           cm.role as my_role, cm.status as my_status, i.id as cat_id, i.name as cat_name, i.icon as cat_icon, i.color as cat_color
      from public.communities c
      left join public.community_members cm on cm.community_id = c.id and cm.user_id = ${userId}
      left join public.interests i on i.id = c.category_id`;
}

type ClubRow = {
  id: string; slug: string; name: string; city: string; country_code: string; logo_id: string | null; cover_id: string | null;
  description: string; member_count: number; status: ClubStatus; plan_active: boolean; my_role: ClubSummary["myRole"];
  my_status: ClubSummary["myStatus"]; membership_mode: ClubSummary["membershipMode"];
  cat_id: string | null; cat_name: string | null; cat_icon: string | null; cat_color: string | null;
};

export const toClub = (r: ClubRow): ClubSummary => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  category: r.cat_id ? { id: r.cat_id, name: r.cat_name!, icon: r.cat_icon!, color: r.cat_color! } : null,
  city: r.city,
  countryCode: r.country_code,
  logoUrl: mediaUrl(r.logo_id),
  coverUrl: mediaUrl(r.cover_id),
  description: r.description,
  memberCount: r.member_count,
  status: r.status,
  planActive: r.plan_active,
  myRole: r.my_role,
  myStatus: r.my_status,
  membershipMode: r.membership_mode,
});

export function clubSelect(tx: Tx, userId: string) {
  return tx`
    select cl.id, cl.slug, cl.name, cl.city, cl.country_code, cl.logo_id, cl.cover_id, cl.description, cl.member_count,
           cl.status, cl.plan_active, case when cm.status = 'active' then cm.role end as my_role,
           cm.status as my_status, cl.membership_mode,
           i.id as cat_id, i.name as cat_name, i.icon as cat_icon, i.color as cat_color
      from public.clubs cl
      left join public.club_members cm on cm.club_id = cl.id and cm.user_id = ${userId}
      left join public.interests i on i.id = cl.category_id`;
}

type EventRow = {
  id: string; title: string; description: string; starts_at: Date; ends_at: Date | null; venue_name: string; address: string | null;
  venue_status: string; city: string; location_type: "in_person" | "online" | "hybrid"; online_url: string | null; venue_kind: string | null; supervisor_id: string | null; cover_id: string | null; max_participants: number | null; participant_count: number; rules: string;
  age_policy: AgePolicy; requires_verification: boolean; status: EventItem["status"]; cat_id: string | null; cat_name: string | null; cat_icon: string | null; cat_color: string | null;
  club_id: string | null; club_slug: string | null; club_name: string | null; club_logo: string | null;
  community_id: string | null; community_slug: string | null; community_name: string | null;
  registered: boolean; saved: boolean; can_manage: boolean;
};

export function eventSelect(tx: Tx, userId: string) {
  return tx`
    select e.id, e.title, e.description, e.starts_at, e.ends_at, e.venue_name, e.address, e.venue_status, e.city, e.location_type, e.online_url, e.venue_kind, e.supervisor_id, e.cover_id,
           e.max_participants, e.participant_count, e.rules, e.age_policy, e.requires_verification, e.status,
           i.id as cat_id, i.name as cat_name, i.icon as cat_icon, i.color as cat_color,
           cl.id as club_id, cl.slug as club_slug, cl.name as club_name, cl.logo_id as club_logo,
           co.id as community_id, co.slug as community_slug, co.name as community_name,
           exists (select 1 from public.event_participants p where p.event_id = e.id and p.user_id = ${userId} and p.status = 'registered') as registered,
           exists (select 1 from public.saved_events s where s.event_id = e.id and s.user_id = ${userId}) as saved,
           (e.creator_id = ${userId}
             or (e.club_id is not null and app.club_role(e.club_id) in ('owner', 'manager'))
             or (e.community_id is not null and app.community_role(e.community_id) in ('owner', 'moderator'))) as can_manage
      from public.events e
      left join public.interests i on i.id = e.category_id
      left join public.clubs cl on cl.id = e.club_id
      left join public.communities co on co.id = e.community_id`;
}

/**
 * Who may see an event: club events while the club is verified and active;
 * community events if the community is public or the member belongs to it;
 * never events outside the member's age group.
 */
export function eventVisible(tx: Tx, user: SessionUser) {
  return tx`
    e.status <> 'removed'
    and (e.age_policy = 'all_ages' or e.age_policy = ${user.isMinor ? "minors_only" : "adults_only"})
    and (
      (e.club_id is not null and (cl.status = 'verified' and cl.plan_active or app.club_role(e.club_id) is not null))
      or (e.community_id is not null and co.status = 'active' and (co.visibility = 'public' or app.community_role(e.community_id) is not null))
    )`;
}

export function toEvent(r: EventRow, user: SessionUser): EventItem {
  const online = r.location_type === "online";
  const hybrid = r.location_type === "hybrid";
  // Who may see the exact place and the join link: registered attendees, organisers, the event's adult
  // supervisor and staff. A club's official venue is its public business address and stays public.
  const insider = r.registered || r.can_manage || r.supervisor_id === user.id || isStaff(user);
  const venueApproved = !online && (r.venue_status === "official" || r.venue_status === "approved");
  const addressVisible = venueApproved && (r.venue_status === "official" || insider);
  const full = r.max_participants !== null && r.participant_count >= r.max_participants;
  const past = r.starts_at.getTime() < Date.now();
  let reason: string | null = null;
  if (r.status !== "scheduled") reason = "This event was cancelled.";
  else if (past) reason = "This event has already started.";
  else if (full && !r.registered) reason = "This event is full.";
  else if (user.needsGuardian) reason = "Your parent or guardian needs to confirm your account first.";
  const category: Interest | null = r.cat_id ? { id: r.cat_id, name: r.cat_name!, icon: r.cat_icon!, color: r.cat_color! } : null;
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    startsAt: r.starts_at.toISOString(),
    endsAt: r.ends_at?.toISOString() ?? null,
    venueName: r.venue_name,
    address: addressVisible ? r.address : null,
    addressNote: online
      ? insider ? "Only participants and organisers see this link." : "The link to join is shown once you register."
      : addressVisible
      ? r.venue_status === "official" ? "Official verified venue of the club" : "Venue approved by TOGETHER. Only participants and organisers see it."
      : venueApproved
      ? "The exact address is shown to participants once you register."
      : r.venue_status === "pending" ? "The address is shown once TOGETHER has approved this venue." : "Only the public meeting point's name and city are shown.",
    city: r.city,
    online,
    onlineUrl: (online || hybrid) && insider ? r.online_url : null,
    hybrid,
    venueKind: r.venue_kind,
    coverUrl: mediaUrl(r.cover_id),
    maxParticipants: r.max_participants,
    participantCount: r.participant_count,
    rules: r.rules,
    agePolicy: r.age_policy,
    requiresVerification: r.requires_verification,
    status: r.status,
    category,
    club: r.club_id ? { id: r.club_id, slug: r.club_slug!, name: r.club_name!, logoUrl: mediaUrl(r.club_logo) } : null,
    community: r.community_id ? { id: r.community_id, slug: r.community_slug!, name: r.community_name! } : null,
    viewer: { registered: r.registered, saved: r.saved, canManage: r.can_manage, canRegister: reason === null && !r.registered, reason, upcoming: r.status === "scheduled" && !past },
  };
}

export type { EventRow, ClubRow, CommunityRow };
