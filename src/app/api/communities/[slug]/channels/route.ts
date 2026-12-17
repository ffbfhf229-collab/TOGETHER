import { handler } from "@/server/api";
import { channelSchema } from "@/lib/validation";
import { checkText } from "@/server/moderation";
import { notFound, forbidden, badRequest } from "@/server/errors";
import { entitlements, type Plan } from "@/lib/constants";

export const POST = handler({ auth: "member", limit: "channelCreate", body: channelSchema }, async ({ params, user, db, body }) => {
  await checkText(`${body.name} ${body.topic}`, { context: "name", field: "name" });
  return db(async (tx) => {
    const [c] = await tx<{ id: string; age_policy: string; role: string; owner_plan: string }[]>`
      select c.id, c.age_policy, app.community_role(c.id) as role, coalesce(m.plan, 'free') as owner_plan
        from public.communities c left join public.members m on m.id = c.owner_id where c.slug = ${params.slug}`;
    if (!c) throw notFound();
    if (!["owner", "moderator"].includes(c.role)) throw forbidden("Only owners and moderators create channels.");
    if (body.kind === "voice" && c.age_policy === "all_ages") {
      throw badRequest("Voice rooms are available in 18+ and teen-only communities, so adults and minors don't meet in unmoderated voice.");
    }
    const [{ n }] = await tx`select count(*)::int as n from public.community_channels where community_id = ${c.id}`;
    const max = entitlements(c.owner_plan as Plan).communityChannels;
    if (n >= max) throw badRequest(`This community can have up to ${max} channels${max < entitlements("premium").communityChannels ? ` (${entitlements("premium").communityChannels} when the owner has TOGETHER PREMIUM)` : ""}.`);
    const [ch] = await tx<{ id: string }[]>`
      insert into public.community_channels (community_id, name, kind, topic, position)
      values (${c.id}, ${body.name}, ${body.kind}, ${body.topic}, ${n}) returning id`;
    if (body.kind !== "voice") {
      await tx`insert into public.conversations (kind, created_by, community_id, channel_id) values ('channel', ${user.id}, ${c.id}, ${ch.id})`;
    }
    return { id: ch.id };
  });
});
