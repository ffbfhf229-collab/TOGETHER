import { z } from "zod";
import { handler, requireGuardianConsent } from "@/server/api";
import { publish } from "@/server/realtime";
import { mediaUrl } from "@/server/storage";
import { notFound, forbidden, badRequest } from "@/server/errors";
import type { Tx } from "@/server/db";
import type { SessionUser } from "@/server/auth";

async function channelFor(tx: Tx, user: SessionUser, channelId: string) {
  const [ch] = await tx<{ id: string; kind: string; community_id: string; age_policy: string; role: string | null; muted_until: Date | null }[]>`
    select ch.id, ch.kind, ch.community_id, c.age_policy, app.community_role(c.id) as role,
           (select muted_until from public.community_members where community_id = c.id and user_id = ${user.id}) as muted_until
      from public.community_channels ch join public.communities c on c.id = ch.community_id
     where ch.id = ${channelId} and c.status = 'active'`;
  if (!ch || ch.kind !== "voice") throw notFound("Voice room not found.");
  if (!ch.role) throw forbidden("Join the community to use its voice rooms.");
  if (ch.age_policy === "all_ages") throw forbidden("Voice rooms are disabled in all-ages communities.");
  return ch;
}

async function participants(tx: Tx, channelId: string) {
  const rows = await tx<{ user_id: string; nickname: string; avatar_id: string | null; muted: boolean }[]>`
    select vp.user_id, pr.nickname, pr.avatar_id, vp.muted
      from public.voice_participants vp join public.profiles pr on pr.user_id = vp.user_id
     where vp.channel_id = ${channelId} and vp.last_seen_at > now() - interval '40 seconds'
     order by vp.joined_at`;
  return rows.map((r) => ({ id: r.user_id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), muted: r.muted }));
}

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    await channelFor(tx, user, params.channelId);
    return { participants: await participants(tx, params.channelId) };
  });
});

const schema = z.object({ action: z.enum(["join", "leave", "heartbeat", "mute", "unmute"]) });

export const POST = handler({ auth: "member", body: schema }, async ({ params, user, db, body }) => {
  requireGuardianConsent(user);
  return db(async (tx) => {
    const ch = await channelFor(tx, user, params.channelId);
    if (body.action === "join") {
      if (ch.muted_until && ch.muted_until.getTime() > Date.now()) throw forbidden("You are muted in this community for now.");
      const list = await participants(tx, ch.id);
      if (list.length >= 8 && !list.some((p) => p.id === user.id)) throw badRequest("This voice room is full (8 people).");
      // A member can be in one voice room at a time.
      await tx`delete from public.voice_participants where user_id = ${user.id} and channel_id <> ${ch.id}`;
      await tx`insert into public.voice_participants (channel_id, user_id) values (${ch.id}, ${user.id})
               on conflict (channel_id, user_id) do update set last_seen_at = now(), joined_at = now(), muted = false`;
      await publish(tx, { topic: `voice:${ch.id}`, type: "voice_join", data: { userId: user.id } });
    } else if (body.action === "leave") {
      await tx`delete from public.voice_participants where channel_id = ${ch.id} and user_id = ${user.id}`;
      await publish(tx, { topic: `voice:${ch.id}`, type: "voice_leave", data: { userId: user.id } });
    } else if (body.action === "heartbeat") {
      await tx`update public.voice_participants set last_seen_at = now() where channel_id = ${ch.id} and user_id = ${user.id}`;
    } else {
      await tx`update public.voice_participants set muted = ${body.action === "mute"} where channel_id = ${ch.id} and user_id = ${user.id}`;
      await publish(tx, { topic: `voice:${ch.id}`, type: "voice_state", data: { userId: user.id, muted: body.action === "mute" } });
    }
    return { participants: await participants(tx, ch.id) };
  });
});
