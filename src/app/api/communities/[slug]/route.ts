import { z } from "zod";
import { handler } from "@/server/api";
import { communitySelect, toCommunity, type CommunityRow } from "@/server/groups";
import { checkText } from "@/server/moderation";
import { assertOwnMedia } from "@/server/profiles";
import { notFound, forbidden, badRequest } from "@/server/errors";
import { resolvePlace } from "@/server/places";
import { assertVerifiedParticipant } from "@/server/verification";
import { communitySchedule } from "@/lib/validation";
import { COUNTRY_CODE_SET, LANGUAGE_CODE_SET } from "@/lib/geo";
import type { Channel } from "@/lib/types";

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const [row] = await tx<(CommunityRow & { rules: string; owner_id: string | null; created_at: Date })[]>`
      select x.*, c2.rules, c2.owner_id, c2.created_at from (${communitySelect(tx, user.id)} where c.slug = ${params.slug}) x
        join public.communities c2 on c2.id = x.id`;
    if (!row) throw notFound("Community not found.");
    const community = toCommunity(row);
    const canRead = community.visibility === "public" || community.myRole !== null;
    if (community.status !== "active" && !community.myRole) throw notFound("Community not found.");
    const channels: Channel[] = canRead
      ? (await tx<{ id: string; name: string; kind: Channel["kind"]; topic: string; conversation_id: string | null; unread: number; voice_count: number }[]>`
          select ch.id, ch.name, ch.kind, ch.topic, cv.id as conversation_id,
                 case when cmm.user_id is null then 0 else
                   (select count(*)::int from public.messages m where m.conversation_id = cv.id and m.created_at > cmm.last_read_at and m.sender_id is distinct from ${user.id} and m.status = 'visible') end as unread,
                 (select count(*)::int from public.voice_participants vp where vp.channel_id = ch.id and vp.last_seen_at > now() - interval '40 seconds') as voice_count
            from public.community_channels ch
            left join public.conversations cv on cv.channel_id = ch.id
            left join public.conversation_members cmm on cmm.conversation_id = cv.id and cmm.user_id = ${user.id}
           where ch.community_id = ${community.id}
           order by ch.position, ch.created_at`).map((c) => ({ id: c.id, name: c.name, kind: c.kind, topic: c.topic, conversationId: c.conversation_id, unread: community.myRole ? c.unread : 0, voiceCount: c.voice_count }))
      : [];
    const [pending] = community.myRole === "owner" || community.myRole === "moderator"
      ? await tx`select count(*)::int as n from public.community_members where community_id = ${community.id} and status = 'pending'`
      : [{ n: 0 }];
    return { community: { ...community, rules: row.rules, createdAt: row.created_at.toISOString(), canRead, pendingRequests: pending.n }, channels };
  });
});

const patch = z.object({
  name: z.string().trim().min(3).max(60).optional(),
  description: z.string().trim().max(1000).optional(),
  rules: z.string().trim().max(2000).optional(),
  categoryId: z.string().nullable().optional(),
  avatarId: z.uuid().nullable().optional(),
  visibility: z.enum(["public", "private"]).optional(),
  activityType: z.enum(["online", "offline", "hybrid"]).optional(),
  language: z.string().refine((c) => LANGUAGE_CODE_SET.has(c), "Unknown language").nullable().optional(),
  countryCode: z.string().refine((c) => COUNTRY_CODE_SET.has(c), "Choose a country").nullable().optional(),
  cityId: z.number().int().positive().max(2_000_000_000).nullable().optional(),
  schedule: communitySchedule.optional(),
  postPolicy: z.enum(["members", "moderators"]).optional(),
});

export const PATCH = handler({ auth: "member", limit: "manage", body: patch }, async ({ params, user, db, body }) => {
  if (body.name) await checkText(body.name, { context: "name", field: "name" });
  if (body.description || body.rules) await checkText(`${body.description ?? ""}\n${body.rules ?? ""}`, { context: "post", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id });
  await db(async (tx) => {
    const [c] = await tx<{ id: string; role: string | null; activity_type: string; age_policy: string; country_code: string | null; city_id: number | null }[]>`
      select id, app.community_role(id) as role, activity_type, age_policy, country_code, city_id from public.communities where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (!["owner", "moderator"].includes(c.role ?? "")) throw forbidden("Only owners and moderators can edit the community.");
    if (body.avatarId) await assertOwnMedia(tx, user.id, body.avatarId, ["community_avatar"]);
    const set: Record<string, unknown> = {};
    if (body.name !== undefined) set.name = body.name;
    if (body.description !== undefined) set.description = body.description;
    if (body.rules !== undefined) set.rules = body.rules;
    if (body.categoryId !== undefined) set.category_id = body.categoryId;
    if (body.avatarId !== undefined) set.avatar_id = body.avatarId;
    if (body.visibility !== undefined) set.visibility = body.visibility;
    if (body.language !== undefined) set.language = body.language;
    if (body.schedule !== undefined) set.schedule = body.schedule ? tx.json(body.schedule) : null;
    if (body.postPolicy !== undefined) {
      if (c.role !== "owner") throw forbidden("Only the owner decides who can post.");
      set.post_policy = body.postPolicy;
    }
    const activity = body.activityType ?? c.activity_type;
    if (body.activityType !== undefined && body.activityType !== c.activity_type) {
      if (c.role !== "owner") throw forbidden("Only the owner can change how the community meets.");
      if (activity === "offline" && c.age_policy === "all_ages") {
        throw badRequest("Offline communities are either 18+ or for teens: minors and adults don't meet in person together.", { activityType: "Not for all ages" });
      }
      if (activity === "offline") await assertVerifiedParticipant(tx, user, { organiser: true });
      if (activity === "online") {
        const [upcoming] = await tx`select 1 from public.events where community_id = ${c.id} and location_type <> 'online' and status = 'scheduled' and starts_at > now() limit 1`;
        if (upcoming) throw badRequest("Cancel the upcoming in-person events first.", { activityType: "Has in-person events" });
      }
      set.activity_type = activity;
    }
    if (activity === "online") {
      if (body.cityId) throw badRequest("Online communities don't have a city.", { cityId: "Online community" });
      if (c.city_id !== null || body.activityType !== undefined) Object.assign(set, { city_id: null, city: null });
      if (body.countryCode !== undefined) set.country_code = body.countryCode;
    } else if (body.cityId !== undefined || body.countryCode !== undefined || body.activityType !== undefined) {
      const place = await resolvePlace(tx, { cityId: body.cityId === undefined ? c.city_id : body.cityId, countryCode: body.countryCode === undefined ? c.country_code : body.countryCode }, "cityId");
      if (!place.cityId) throw badRequest("Choose the city from the list.", { cityId: "Choose the city from the list" });
      Object.assign(set, { city_id: place.cityId, city: place.city, country_code: place.countryCode });
    }
    if (Object.keys(set).length) await tx`update public.communities set ${tx(set as Record<string, never>)} where id = ${c.id}`;
  });
  return { ok: true };
});

export const DELETE = handler({ auth: "member" }, async ({ params, db }) => {
  await db(async (tx) => {
    const [c] = await tx`select id, app.community_role(id) as role from public.communities where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (c.role !== "owner") throw forbidden("Only the owner can delete the community.");
    await tx`delete from public.communities where id = ${c.id}`;
  });
  return { ok: true };
});
