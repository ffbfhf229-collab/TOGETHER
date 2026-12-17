import { handler, requireGuardianConsent } from "@/server/api";
import { communitySchema } from "@/lib/validation";
import { resolvePlace } from "@/server/places";
import { assertVerifiedParticipant } from "@/server/verification";
import { checkText } from "@/server/moderation";
import { uniqueSlug, communitySelect, toCommunity, type CommunityRow } from "@/server/groups";
import { assertOwnMedia } from "@/server/profiles";
import { badRequest } from "@/server/errors";
import type { AgePolicy } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ user, db, query }) => {
  const q = (query.get("q") ?? "").trim().slice(0, 60);
  const category = query.get("category");
  const mine = query.get("mine") === "1";
  const rows = await db((tx) => tx<CommunityRow[]>`
    ${communitySelect(tx, user.id)}
     where c.status = 'active'
       and (c.age_policy = 'all_ages' or c.age_policy = ${user.isMinor ? "minors_only" : "adults_only"} or cm.status = 'active')
       and (${!mine} or cm.status in ('active', 'pending'))
       and (${q} = '' or c.name ilike ${"%" + q.replace(/[%_\\]/g, "\\$&") + "%"} or c.description ilike ${"%" + q.replace(/[%_\\]/g, "\\$&") + "%"})
       and (${category}::text is null or c.category_id = ${category}::text)
     order by (cm.status = 'active') desc nulls last,
              (c.category_id in (select interest_id from public.user_interests where user_id = ${user.id})) desc nulls last,
              c.member_count desc, c.created_at desc
     limit 60`);
  return { items: rows.map(toCommunity) };
});

export const POST = handler({ auth: "member", body: communitySchema, limit: "communityCreate" }, async ({ body, user, db }) => {
  requireGuardianConsent(user);
  if (body.agePolicy === "adults_only" && user.isMinor) throw badRequest("Only adults can create 18+ communities.", { agePolicy: "Not allowed" });
  if (body.agePolicy === "minors_only" && !user.isMinor) throw badRequest("Only members under 18 can create teen communities.", { agePolicy: "Not allowed" });
  await checkText(body.name, { context: "name", field: "name" });
  await checkText(`${body.description}\n${body.rules}`, { context: "post", isMinor: user.isMinor, accountCreatedAt: user.createdAt, userId: user.id, field: "description" });
  const result = await db(async (tx) => {
    if (body.avatarId) await assertOwnMedia(tx, user.id, body.avatarId, ["community_avatar"]);
    // An offline community organises in-person meetups: its founder must be approved for offline activities.
    if (body.activityType === "offline") await assertVerifiedParticipant(tx, user, { organiser: true, adultsOnly: body.agePolicy === "adults_only" });
    const place = body.activityType === "online" ? null : await resolvePlace(tx, { cityId: body.cityId ?? null, countryCode: body.countryCode ?? null }, "cityId");
    const slug = await uniqueSlug(tx, "communities", body.name);
    const [c] = await tx<{ id: string }[]>`
      insert into public.communities (slug, name, description, rules, category_id, avatar_id, visibility, age_policy, owner_id,
                                      activity_type, language, country_code, city_id, city, schedule, post_policy)
      values (${slug}, ${body.name}, ${body.description}, ${body.rules}, ${body.categoryId ?? null}, ${body.avatarId ?? null},
              ${body.visibility}, ${body.agePolicy}, ${user.id}, ${body.activityType}, ${body.language ?? null},
              ${place?.countryCode ?? body.countryCode ?? null}, ${place?.cityId ?? null}, ${place?.city ?? null},
              ${body.schedule ? tx.json(body.schedule) : null}, ${body.postPolicy})
      returning id`;
    await tx`insert into public.community_members (community_id, user_id, role) values (${c.id}, ${user.id}, 'owner')`;
    const channels: { name: string; kind: string; topic: string }[] = [
      { name: "general", kind: "text", topic: "Talk about anything" },
      { name: "announcements", kind: "announcements", topic: "News from the moderators" },
    ];
    if ((body.agePolicy as AgePolicy) !== "all_ages") channels.push({ name: "lounge", kind: "voice", topic: "Hang out by voice" });
    for (const [i, ch] of channels.entries()) {
      const [row] = await tx<{ id: string }[]>`
        insert into public.community_channels (community_id, name, kind, topic, position) values (${c.id}, ${ch.name}, ${ch.kind}, ${ch.topic}, ${i}) returning id`;
      if (ch.kind !== "voice") {
        await tx`insert into public.conversations (kind, created_by, community_id, channel_id) values ('channel', ${user.id}, ${c.id}, ${row.id})`;
      }
    }
    return { id: c.id, slug };
  });
  return result;
});
