import { handler, requireGuardianConsent } from "@/server/api";
import { eventSchema } from "@/lib/validation";
import { eventSelect, eventVisible, toEvent, agePolicyAllows, type EventRow } from "@/server/groups";
import { checkText } from "@/server/moderation";
import { assertOwnMedia } from "@/server/profiles";
import { notify } from "@/server/notify";
import { notFound, forbidden, badRequest, paymentRequired } from "@/server/errors";
import type { AgePolicy } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ user, db, query }) => {
  const scope = query.get("scope") ?? "upcoming";
  const clubId = query.get("clubId");
  const communityId = query.get("communityId");
  const q = (query.get("q") ?? "").trim().slice(0, 60);
  const like = "%" + q.replace(/[%_\\]/g, "\\$&") + "%";
  const city = (query.get("city") ?? "").trim().slice(0, 80);
  const category = query.get("category");
  const past = query.get("past") === "1";
  // Calendar view: every event that starts in [from, to), at most ~6 weeks.
  const from = isoParam(query.get("from"));
  const to = isoParam(query.get("to"));
  const range = from && to && to > from && to.getTime() - from.getTime() <= 43 * 86400_000 ? { from, to } : null;
  return db(async (tx) => {
    const scopeFilter =
      scope === "mine" ? tx`exists (select 1 from public.event_participants p where p.event_id = e.id and p.user_id = ${user.id} and p.status = 'registered')`
      : scope === "saved" ? tx`exists (select 1 from public.saved_events s where s.event_id = e.id and s.user_id = ${user.id})`
      : scope === "managing" ? tx`(e.creator_id = ${user.id} or (e.club_id is not null and app.club_role(e.club_id) in ('owner', 'manager')) or (e.community_id is not null and app.community_role(e.community_id) in ('owner', 'moderator')))`
      : clubId ? tx`e.club_id = ${clubId}::uuid`
      : communityId ? tx`e.community_id = ${communityId}::uuid`
      : tx`true`;
    const rows = await tx<EventRow[]>`
      ${eventSelect(tx, user.id)} where ${eventVisible(tx, user)}
         and ${scopeFilter}
         and ${range ? tx`e.starts_at >= ${range.from} and e.starts_at < ${range.to}` : past ? tx`e.starts_at < now()` : tx`coalesce(e.ends_at, e.starts_at + interval '3 hours') > now()`}
         and (${scope !== "upcoming" || !!clubId || !!communityId} or e.status = 'scheduled')
         and (${q} = '' or e.title ilike ${like} or e.description ilike ${like} or e.venue_name ilike ${like})
         and (${city} = '' or lower(e.city) = lower(${city}))
         and (${category}::text is null or e.category_id = ${category}::text)
       order by ${past && !range ? tx`e.starts_at desc` : tx`e.starts_at asc`}
       limit ${range ? 300 : 80}`;
    return { items: rows.map((r) => toEvent(r, user)) };
  });
});

function isoParam(v: string | null): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const POST = handler({ auth: "member", body: eventSchema, limit: "eventCreate" }, async ({ body, user, db }) => {
  requireGuardianConsent(user);
  await checkText(`${body.title}\n${body.venueName}`, { context: "name", field: "title" });
  await checkText(`${body.description}\n${body.rules}`, { context: "post", isMinor: user.isMinor, accountCreatedAt: user.createdAt, field: "description" });
  return db(async (tx) => {
    if (body.coverId) await assertOwnMedia(tx, user.id, body.coverId, ["event_cover", "post"]);
    let venueStatus: string;
    let address: string | null = null;
    let venueName = body.venueName;
    let city = body.city;
    let country: string | null = null;
    let agePolicy = body.agePolicy as AgePolicy;
    let clubId: string | null = null;
    let communityId: string | null = null;

    if (body.online && body.onlineUrl) {
      // Same link rules as posts: no shorteners, raw IPs or downloads, and not from brand-new accounts.
      await checkText(body.onlineUrl, { context: "post", accountCreatedAt: user.createdAt, field: "onlineUrl" });
    }
    if (body.clubId) {
      const [c] = await tx<{ id: string; name: string; status: string; plan_active: boolean; role: string | null; venue_name: string; venue_address: string; city: string; country_code: string }[]>`
        select id, name, status, plan_active, app.club_role(id) as role, venue_name, venue_address, city, country_code from public.clubs where id = ${body.clubId}`;
      if (!c) throw notFound("Club not found.");
      if (c.role !== "owner" && c.role !== "manager") throw forbidden("Only club owners and managers create club events.");
      if (c.status !== "verified") throw forbidden("Your club needs to be verified before it can publish events.");
      if (!c.plan_active) throw paymentRequired("Club events need an active Club plan (€9.99/month).");
      clubId = c.id;
      country = c.country_code;
      if (body.online) {
        venueName = "Online";
        city = "Online";
        venueStatus = "hidden";
      } else if (body.useClubVenue) {
        venueName = c.venue_name;
        address = c.venue_address;
        city = c.city;
        venueStatus = "official";
      } else {
        if (!body.address || body.address.length < 8) throw badRequest("Enter the full address of the venue.", { address: "Required" });
        await checkText(body.address, { context: "name", field: "address" });
        address = body.address;
        venueStatus = "pending";
      }
    } else {
      const [c] = await tx<{ id: string; name: string; status: string; age_policy: AgePolicy; role: string | null }[]>`
        select id, name, status, age_policy, app.community_role(id) as role from public.communities where id = ${body.communityId!}`;
      if (!c || c.status !== "active") throw notFound("Community not found.");
      if (c.role !== "owner" && c.role !== "moderator") throw forbidden("Only community owners and moderators create events.");
      communityId = c.id;
      // Community events never store an address: only a public meeting point by name and city.
      venueStatus = "hidden";
      if (body.online) {
        venueName = "Online";
        city = "Online";
      }
      if (c.age_policy !== "all_ages") agePolicy = c.age_policy;
    }
    if (!agePolicyAllows(agePolicy, user)) throw badRequest("You can't create an event for an age group you're not in.", { agePolicy: "Not allowed" });

    const [e] = await tx<{ id: string }[]>`
      insert into public.events (club_id, community_id, creator_id, title, description, category_id, starts_at, ends_at,
                                 venue_name, address, city, country_code, venue_status, max_participants, cover_id, rules, age_policy,
                                 location_type, online_url)
      values (${clubId}, ${communityId}, ${user.id}, ${body.title}, ${body.description}, ${body.categoryId ?? null},
              ${body.startsAt}, ${body.endsAt ?? null}, ${venueName}, ${address}, ${city}, ${country}, ${venueStatus},
              ${body.maxParticipants ?? null}, ${body.coverId ?? null}, ${body.rules}, ${agePolicy},
              ${body.online ? "online" : "in_person"}, ${body.online ? body.onlineUrl! : null})
      returning id`;
    if (venueStatus === "pending") {
      const staff = await tx<{ id: string }[]>`select id from public.members where role in ('admin', 'moderator') and status = 'active'`;
      for (const s of staff) await notify(tx, { userId: s.id, type: "venue_status", actorId: user.id, entityType: "event", entityId: e.id, data: { title: body.title, status: "pending", staff: true } });
    }
    return { id: e.id, venueStatus };
  });
});
