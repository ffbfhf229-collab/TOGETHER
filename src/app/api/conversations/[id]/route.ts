import { z } from "zod";
import { handler } from "@/server/api";
import { conversationAccess } from "@/server/chats";
import { pairInfo, directMessageBlocker } from "@/server/safety";
import { mediaUrl } from "@/server/storage";
import { checkText } from "@/server/moderation";
import { badRequest, forbidden } from "@/server/errors";
import { isOnlineHere } from "@/server/realtime";
import { MAX_PINNED_CHATS, type Plan } from "@/lib/constants";

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  return db(async (tx) => {
    const { conv, member, communityRole } = await conversationAccess(tx, user, params.id);
    const members = conv.kind === "channel"
      ? []
      : await tx<{ id: string; nickname: string; avatar_id: string | null; plan: Plan; role: string }[]>`
          select cm.user_id as id, pr.nickname, pr.avatar_id, m.plan, cm.role
            from public.conversation_members cm join public.profiles pr on pr.user_id = cm.user_id join public.members m on m.id = cm.user_id
           where cm.conversation_id = ${conv.id} order by (cm.role = 'owner') desc, pr.nickname`;
    let title = conv.title ?? "Group";
    let other: { id: string; nickname: string; avatarUrl: string | null; plan: Plan } | null = null;
    let canSend = true;
    let reason: string | null = null;
    let canCall = false;
    let presence: { online: boolean; lastActiveAt: string | null } | null = null;
    let otherReadAt: string | null = null;
    let matchId: string | null = null;
    if (conv.kind === "direct" || conv.kind === "intro") {
      const o = members.find((m) => m.id !== user.id);
      if (o) {
        other = { id: o.id, nickname: o.nickname, avatarUrl: mediaUrl(o.avatar_id), plan: o.plan };
        title = o.nickname;
        const pair = await pairInfo(tx, user, o.id);
        if (conv.kind === "direct") {
          reason = pair ? directMessageBlocker(user, o.id, pair) : "This member is no longer available.";
          canCall = reason === null && !!pair?.isFriend;
        } else {
          reason = !pair || pair.blockedMe || pair.targetStatus !== "active" || !pair.sameAgeGroup ? "You can't message this member." : pair.blockedByMe ? "Unblock this member to message them." : null;
          const [m] = await tx<{ id: string }[]>`select id from public.friend_matches where conversation_id = ${conv.id} order by created_at desc limit 1`;
          matchId = m?.id ?? null;
        }
        canSend = reason === null;
        // Online status: only when both members show theirs (Settings → Privacy).
        const [st] = await tx<{ mine: boolean; theirs: boolean; last_active_at: Date; read_at: Date | null }[]>`
          select coalesce((select show_online from public.user_privacy_settings where user_id = ${user.id}), true) as mine,
                 coalesce((select show_online from public.user_privacy_settings where user_id = ${o.id}), true) as theirs,
                 (select last_active_at from public.members where id = ${o.id}) as last_active_at,
                 (select last_read_at from public.conversation_members where conversation_id = ${conv.id} and user_id = ${o.id}) as read_at`;
        if (st?.mine && st.theirs && pair && !pair.blockedByMe && !pair.blockedMe) {
          const online = isOnlineHere(o.id) || Date.now() - st.last_active_at.getTime() < 6 * 60_000;
          presence = { online, lastActiveAt: online ? null : st.last_active_at.toISOString() };
        }
        otherReadAt = st?.read_at?.toISOString() ?? null;
      }
    } else if (conv.kind === "channel") {
      const [ch] = await tx`select name, kind from public.community_channels where id = ${conv.channel_id}`;
      title = `#${ch?.name ?? "channel"}`;
      canSend = !!communityRole && (ch?.kind !== "announcements" || ["owner", "moderator"].includes(communityRole));
      if (!communityRole) reason = "Join the community to write here.";
      else if (!canSend) reason = "Only owners and moderators post here.";
    }
    if (conv.closed_at) {
      canSend = false;
      canCall = false;
      reason = conv.kind === "intro" ? "This intro chat has ended." : "This chat has ended.";
    }
    if (user.needsGuardian) {
      canSend = false;
      canCall = false;
      reason = "Messaging needs your parent's or guardian's consent first.";
    }
    return {
      conversation: {
        id: conv.id,
        kind: conv.kind,
        title,
        postId: conv.post_id,
        communityId: conv.community_id,
        myRole: member?.role ?? communityRole,
        muted: member?.muted ?? false,
        pinned: !!member?.pinned_at,
        archived: member?.archived ?? false,
        other,
        canSend,
        reason,
        canCall,
        presence,
        otherReadAt,
        matchId,
        closed: !!conv.closed_at,
        members: members.map((m) => ({ id: m.id, nickname: m.nickname, avatarUrl: mediaUrl(m.avatar_id), plan: m.plan, role: m.role })),
      },
    };
  });
});

const patch = z.object({
  muted: z.boolean().optional(),
  hidden: z.boolean().optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  title: z.string().trim().min(1).max(80).optional(),
});

export const PATCH = handler({ auth: "member", body: patch }, async ({ params, user, db, body }) => {
  if (body.title) await checkText(body.title, { context: "name", field: "title" });
  await db(async (tx) => {
    const { conv, member } = await conversationAccess(tx, user, params.id);
    if (body.title !== undefined) {
      if (conv.kind !== "group" || !member || !["owner", "admin"].includes(member.role)) throw forbidden("Only the group owner can rename it.");
      await tx`update public.conversations set title = ${body.title} where id = ${conv.id}`;
    }
    if (body.muted !== undefined || body.hidden !== undefined) {
      await tx`
        insert into public.conversation_members (conversation_id, user_id, muted, hidden)
        values (${conv.id}, ${user.id}, ${body.muted ?? false}, ${body.hidden ?? false})
        on conflict (conversation_id, user_id) do update set
          muted = coalesce(${body.muted ?? null}::boolean, conversation_members.muted),
          hidden = coalesce(${body.hidden ?? null}::boolean, conversation_members.hidden)`;
    }
    if (body.pinned !== undefined || body.archived !== undefined) {
      // Pinning and archiving only sort your own list of direct chats and groups.
      if (!member || !["direct", "group", "intro"].includes(conv.kind)) throw badRequest("Only your chats can be pinned or archived.");
      if (body.pinned && !member.pinned_at) {
        const [{ n }] = await tx<{ n: number }[]>`
          select count(*)::int as n from public.conversation_members
           where user_id = ${user.id} and pinned_at is not null and conversation_id <> ${conv.id}`;
        if (n >= MAX_PINNED_CHATS) throw badRequest(`You can pin up to ${MAX_PINNED_CHATS} chats. Unpin one first.`);
      }
      // Archiving takes a chat off the top; pinning brings it back from the archive.
      const pinned = body.archived ? false : body.pinned;
      const archived = body.pinned ? false : body.archived;
      await tx`
        update public.conversation_members set
          pinned_at = case when ${pinned ?? null}::boolean is null then pinned_at
                           when ${pinned ?? null}::boolean then coalesce(pinned_at, now())
                           else null end,
          archived = coalesce(${archived ?? null}::boolean, archived)
         where conversation_id = ${conv.id} and user_id = ${user.id}`;
    }
  });
  return { ok: true };
});
