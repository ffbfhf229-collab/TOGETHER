import { z } from "zod";
import { handler } from "@/server/api";
import { communitySelect, toCommunity, type CommunityRow } from "@/server/groups";
import { checkText } from "@/server/moderation";
import { assertOwnMedia } from "@/server/profiles";
import { notFound, forbidden } from "@/server/errors";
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
});

export const PATCH = handler({ auth: "member", limit: "manage", body: patch }, async ({ params, user, db, body }) => {
  if (body.name) await checkText(body.name, { context: "name", field: "name" });
  if (body.description || body.rules) await checkText(`${body.description ?? ""}\n${body.rules ?? ""}`, { context: "post", isMinor: user.isMinor, accountCreatedAt: user.createdAt });
  await db(async (tx) => {
    const [c] = await tx`select id, app.community_role(id) as role from public.communities where slug = ${params.slug}`;
    if (!c) throw notFound();
    if (!["owner", "moderator"].includes(c.role)) throw forbidden("Only owners and moderators can edit the community.");
    if (body.avatarId) await assertOwnMedia(tx, user.id, body.avatarId, ["community_avatar"]);
    const set: Record<string, unknown> = {};
    if (body.name !== undefined) set.name = body.name;
    if (body.description !== undefined) set.description = body.description;
    if (body.rules !== undefined) set.rules = body.rules;
    if (body.categoryId !== undefined) set.category_id = body.categoryId;
    if (body.avatarId !== undefined) set.avatar_id = body.avatarId;
    if (body.visibility !== undefined) set.visibility = body.visibility;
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
