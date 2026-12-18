import "server-only";
import type { Tx } from "./db";
import type { SessionUser } from "./auth";
import { mediaUrl } from "./storage";
import { publish } from "./realtime";
import { checkText, autoReport, checkDuplicateMessage } from "./moderation";
import { pairInfo, directMessageBlocker, type Pair } from "./safety";
import { assertMayMessage, screenMessage, queueReview } from "./trust";
import { getPost, viewerOf } from "./posts";
import { forbidden, notFound, badRequest } from "./errors";
import type { ConversationItem, Message, MessageReactionGroup } from "@/lib/types";
import { MESSAGE_EDIT_MINUTES, type MessageReaction, type Plan } from "@/lib/constants";

export async function listConversations(tx: Tx, user: SessionUser): Promise<ConversationItem[]> {
  const rows = await tx<{
    id: string; kind: ConversationItem["kind"]; title: string | null; muted: boolean; last_read_at: Date;
    member_count: number; other_id: string | null; other_nickname: string | null; other_avatar: string | null; other_plan: Plan | null; closed: boolean;
    pinned_at: Date | null; archived: boolean;
    last_body: string | null; last_kind: string | null; last_sender: string | null; last_at: Date | null; last_status: string | null;
    unread: number; blocked: boolean;
  }[]>`
    select c.id, c.kind, c.title, cm.muted, cm.last_read_at, c.closed_at is not null as closed, cm.pinned_at, cm.archived,
           (select count(*)::int from public.conversation_members x where x.conversation_id = c.id) as member_count,
           o.user_id as other_id, op.nickname as other_nickname, op.avatar_id as other_avatar, om.plan as other_plan,
           lm.body as last_body, lm.kind as last_kind, lp.nickname as last_sender, lm.created_at as last_at, lm.status as last_status,
           (select count(*)::int from public.messages u
             where u.conversation_id = c.id and u.created_at > cm.last_read_at
               and u.sender_id is distinct from ${user.id} and u.status = 'visible') as unread,
           (o.user_id is not null and app.is_blocked_between(${user.id}, o.user_id)) as blocked
      from public.conversation_members cm
      join public.conversations c on c.id = cm.conversation_id and c.kind in ('direct', 'group', 'intro')
      left join public.conversation_members o on c.kind in ('direct', 'intro') and o.conversation_id = c.id and o.user_id <> ${user.id}
      left join public.profiles op on op.user_id = o.user_id
      left join public.members om on om.id = o.user_id
      left join lateral (select body, kind, sender_id, created_at, status from public.messages
                          where conversation_id = c.id order by created_at desc limit 1) lm on true
      left join public.profiles lp on lp.user_id = lm.sender_id
     where cm.user_id = ${user.id} and not cm.hidden
     order by (cm.pinned_at is not null) desc, cm.pinned_at desc, coalesce(c.last_message_at, c.created_at) desc
     limit 200`;
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    closed: r.closed,
    title: r.kind === "direct" || r.kind === "intro" ? (r.other_nickname ?? "Deleted member") : (r.title ?? "Group"),
    avatarUrl: r.kind === "direct" || r.kind === "intro" ? mediaUrl(r.other_avatar) : null,
    other: r.other_id && r.other_nickname ? { id: r.other_id, nickname: r.other_nickname, avatarUrl: mediaUrl(r.other_avatar), plan: r.other_plan ?? "free" } : null,
    memberCount: r.member_count,
    lastMessage: r.last_at
      ? {
          body: r.last_status === "visible"
            ? r.last_kind === "image" ? "Photo" : r.last_kind === "audio" ? "Voice message" : r.last_kind === "post" ? "Shared a post" : (r.last_body ?? "")
            : "Message deleted",
          kind: r.last_kind ?? "text",
          senderNickname: r.last_sender,
          createdAt: r.last_at.toISOString(),
        }
      : null,
    unread: r.unread,
    muted: r.muted,
    blocked: r.blocked,
    pinned: !!r.pinned_at,
    archived: r.archived,
  }));
}

type MessageRow = {
  id: string; conversation_id: string; kind: Message["kind"]; body: string; created_at: Date; status: Message["status"];
  sender_id: string | null; nickname: string | null; avatar_id: string | null; plan: Plan | null;
  media_id: string | null; media_kind: "image" | "video" | "audio" | null; media_mime: string | null; media_w: number | null; media_h: number | null; media_duration: number | null;
  shared_post_id: string | null; edited_at: Date | null;
  reply_to: string | null; reply_body: string | null; reply_kind: Message["kind"] | null; reply_status: Message["status"] | null;
  reply_nickname: string | null; reply_blocked: boolean | null;
  reactions: { emoji: string; userIds: string[] }[] | null;
};

export async function loadMessages(tx: Tx, user: SessionUser, conversationId: string, before: Date | null, limit = 40, onlyId: string | null = null): Promise<Message[]> {
  const rows = await tx<MessageRow[]>`
    select msg.id, msg.conversation_id, msg.kind, msg.body, msg.created_at, msg.status, msg.sender_id,
           pr.nickname, pr.avatar_id, m.plan, msg.media_id, md.kind as media_kind, md.mime as media_mime,
           md.width as media_w, md.height as media_h, md.duration_ms as media_duration, msg.shared_post_id, msg.edited_at,
           msg.reply_to, rm.body as reply_body, rm.kind as reply_kind, rm.status as reply_status, rp.nickname as reply_nickname,
           (rm.sender_id is not null and exists (select 1 from public.blocks b where b.blocker_id = ${user.id} and b.blocked_id = rm.sender_id)) as reply_blocked,
           (select json_agg(json_build_object('emoji', g.emoji, 'userIds', g.ids) order by g.first)
              from (select r.emoji, array_agg(r.user_id order by r.created_at) as ids, min(r.created_at) as first
                      from public.message_reactions r
                     where r.message_id = msg.id
                       and not exists (select 1 from public.blocks b where b.blocker_id = ${user.id} and b.blocked_id = r.user_id)
                     group by r.emoji) g) as reactions
      from public.messages msg
      left join public.profiles pr on pr.user_id = msg.sender_id
      left join public.members m on m.id = msg.sender_id
      left join public.media md on md.id = msg.media_id
      left join public.messages rm on rm.id = msg.reply_to
      left join public.profiles rp on rp.user_id = rm.sender_id
     where msg.conversation_id = ${conversationId}
       and (${onlyId}::uuid is null or msg.id = ${onlyId}::uuid)
       and (${before}::timestamptz is null or msg.created_at < ${before}::timestamptz)
       and (msg.sender_id is null or not exists (select 1 from public.blocks b where b.blocker_id = ${user.id} and b.blocked_id = msg.sender_id))
     order by msg.created_at desc
     limit ${limit}`;
  const v = viewerOf(user);
  const out: Message[] = [];
  for (const r of rows.reverse()) {
    let sharedPost: Message["sharedPost"] = null;
    if (r.shared_post_id && r.status === "visible") {
      const p = await getPost(tx, v, r.shared_post_id);
      if (p) {
        const thumb = p.media.find((x) => x.kind === "image");
        sharedPost = { id: p.id, title: p.title, body: p.body.slice(0, 140), authorNickname: p.author.nickname, thumbUrl: thumb?.url ?? null };
      }
    }
    const visible = r.status === "visible";
    out.push({
      id: r.id,
      conversationId: r.conversation_id,
      kind: r.kind,
      body: visible ? r.body : "",
      createdAt: r.created_at.toISOString(),
      status: r.status,
      sender: r.sender_id && r.nickname ? { id: r.sender_id, nickname: r.nickname, avatarUrl: mediaUrl(r.avatar_id), plan: r.plan ?? "free" } : null,
      media: visible && r.media_id
        ? { id: r.media_id, kind: r.media_kind ?? "image", url: mediaUrl(r.media_id)!, width: r.media_w, height: r.media_h, mime: r.media_mime ?? "image/webp", durationMs: r.media_duration }
        : null,
      sharedPost,
      replyTo: visible && r.reply_to
        ? (() => {
            const gone = r.reply_status !== "visible" || !!r.reply_blocked;
            return {
              id: r.reply_to,
              senderNickname: gone ? null : r.reply_nickname,
              body: gone ? "" : replySnippet(r.reply_kind, r.reply_body ?? ""),
              kind: r.reply_kind ?? "text",
              gone,
            };
          })()
        : null,
      reactions: visible ? toReactions(r.reactions) : [],
      editedAt: visible && r.edited_at ? r.edited_at.toISOString() : null,
    });
  }
  return out;
}

function replySnippet(kind: Message["kind"] | null, body: string) {
  if (body) return body.length > 160 ? `${body.slice(0, 157)}…` : body;
  return kind === "image" ? "Photo" : kind === "audio" ? "Voice message" : kind === "post" ? "Shared a post" : "";
}

function toReactions(raw: MessageRow["reactions"]): MessageReactionGroup[] {
  return (raw ?? []).map((g) => ({ emoji: g.emoji, count: g.userIds.length, userIds: g.userIds }));
}

/** One message as the member sees it (null when it's hidden from them, e.g. a blocked sender). */
export async function loadMessage(tx: Tx, user: SessionUser, id: string): Promise<Message | null> {
  const [m] = await tx<{ conversation_id: string }[]>`select conversation_id from public.messages where id = ${id}`;
  if (!m) return null;
  await conversationAccess(tx, user, m.conversation_id);
  const [msg] = await loadMessages(tx, user, m.conversation_id, null, 1, id);
  return msg ?? null;
}

export async function conversationAccess(tx: Tx, user: SessionUser, id: string) {
  const [c] = await tx<{ id: string; kind: "direct" | "group" | "channel" | "intro"; title: string | null; community_id: string | null; channel_id: string | null; channel_kind: string | null; created_by: string | null; post_id: string | null; closed_at: Date | null }[]>`
    select c.id, c.kind, c.title, c.community_id, c.channel_id, ch.kind as channel_kind, c.created_by, c.post_id, c.closed_at
      from public.conversations c left join public.community_channels ch on ch.id = c.channel_id
     where c.id = ${id}`;
  if (!c) throw notFound("Conversation not found.");
  const [m] = await tx<{ role: string; muted: boolean; pinned_at: Date | null; archived: boolean }[]>`
    select role, muted, pinned_at, archived from public.conversation_members where conversation_id = ${id} and user_id = ${user.id}`;
  let communityRole: string | null = null;
  let mutedUntil: Date | null = null;
  if (c.kind === "channel") {
    const [cm] = await tx<{ role: string; muted_until: Date | null }[]>`
      select role, muted_until from public.community_members where community_id = ${c.community_id} and user_id = ${user.id} and status = 'active'`;
    communityRole = cm?.role ?? null;
    mutedUntil = cm?.muted_until ?? null;
  } else if (!m) {
    throw notFound("Conversation not found.");
  }
  return { conv: c, member: m ?? null, communityRole, mutedUntil };
}

/**
 * Everything that has to hold before a member writes into a conversation
 * (sending, editing, reacting, typing): consent, open chat, blocks, age groups,
 * community membership and channel rules. Returns who else should be told.
 */
async function writeAccess(tx: Tx, user: SessionUser, conversationId: string) {
  if (user.needsGuardian) throw forbidden("Messaging needs your parent's or guardian's consent first.");
  const { conv, communityRole, mutedUntil } = await conversationAccess(tx, user, conversationId);
  if (conv.closed_at) throw forbidden("This chat has ended.");

  let recipients: string[] = [];
  // Restricted chats get the contact-information filter (see server/trust.ts).
  let restricted = false;
  let minorInvolved = user.isMinor;
  if (conv.kind === "intro") {
    const [other] = await tx<{ user_id: string }[]>`select user_id from public.conversation_members where conversation_id = ${conv.id} and user_id <> ${user.id}`;
    if (!other) throw forbidden("This chat has ended.");
    const pair = await pairInfo(tx, user, other.user_id);
    const blocker = pair ? introMessageBlocker(pair) : "You can't message this member.";
    if (blocker) throw forbidden(blocker);
    recipients = [other.user_id];
    restricted = true;
    minorInvolved ||= !!pair?.targetIsMinor;
  } else if (conv.kind === "direct") {
    const [other] = await tx<{ user_id: string }[]>`select user_id from public.conversation_members where conversation_id = ${conv.id} and user_id <> ${user.id}`;
    if (!other) throw forbidden("This conversation is closed.");
    const pair = await pairInfo(tx, user, other.user_id);
    const blocker = pair ? directMessageBlocker(user, other.user_id, pair) : "You can't message this member.";
    if (blocker) throw forbidden(blocker);
    recipients = [other.user_id];
    minorInvolved ||= !!pair?.targetIsMinor;
    restricted = !pair?.isFriend || minorInvolved;
  } else if (conv.kind === "group") {
    const rows = await tx<{ user_id: string; is_minor: boolean }[]>`
      select cm.user_id, m.is_minor from public.conversation_members cm join public.members m on m.id = cm.user_id
       where cm.conversation_id = ${conv.id} and cm.user_id <> ${user.id}`;
    recipients = rows.map((r) => r.user_id);
    minorInvolved ||= rows.some((r) => r.is_minor);
    restricted = minorInvolved;
  } else {
    if (!communityRole) throw forbidden("Join the community to write here.");
    if (mutedUntil && mutedUntil.getTime() > Date.now()) throw forbidden("A moderator muted you in this community for now.");
    if (conv.channel_kind === "announcements" && !["owner", "moderator"].includes(communityRole)) {
      throw forbidden("Only owners and moderators can post in announcement channels.");
    }
    if (conv.channel_kind === "voice") throw badRequest("This is a voice room.");
  }
  await assertMayMessage(tx, user, restricted);
  return { conv, recipients, chat: { restricted, minorInvolved } };
}

export async function sendMessage(
  tx: Tx,
  user: SessionUser,
  conversationId: string,
  input: { body: string; mediaId?: string; sharedPostId?: string; replyToId?: string },
): Promise<Message & { safetyNotice: string | null }> {
  const { conv, recipients, chat } = await writeAccess(tx, user, conversationId);
  if (input.replyToId) {
    const [target] = await tx<{ id: string }[]>`
      select id from public.messages
       where id = ${input.replyToId} and conversation_id = ${conv.id} and status = 'visible' and kind not in ('system', 'call')`;
    if (!target) throw badRequest("The message you're replying to is no longer available.");
  }

  const { flagged } = await checkText(input.body, { context: "message", isMinor: user.isMinor, accountCreatedAt: user.createdAt });
  await checkDuplicateMessage(tx, user.id, input.body);
  const screen = await screenMessage(tx, user, conv.id, input.body, chat);
  let kind: Message["kind"] = input.sharedPostId ? "post" : "text";
  if (input.mediaId) {
    const [m] = await tx<{ kind: string }[]>`
      select kind from public.media where id = ${input.mediaId} and owner_id = ${user.id} and purpose in ('message', 'voice')`;
    if (!m) throw badRequest("That file was not found. Upload it again.");
    kind = m.kind === "audio" ? "audio" : "image";
  }
  if (input.sharedPostId && !(await getPost(tx, viewerOf(user), input.sharedPostId))) {
    throw badRequest("This post can't be shared.");
  }
  const [row] = await tx<{ id: string; created_at: Date }[]>`
    insert into public.messages (conversation_id, sender_id, kind, body, media_id, shared_post_id, reply_to)
    values (${conv.id}, ${user.id}, ${kind}, ${input.body}, ${input.mediaId ?? null}, ${input.sharedPostId ?? null}, ${input.replyToId ?? null})
    returning id, created_at`;
  if (flagged) await autoReport(tx, { type: "message", id: row.id, userId: user.id }, flagged);
  else if (screen.review) await queueReview(tx, user, row.id, screen.review);
  await publish(tx, { topic: `conv:${conv.id}`, type: "message", data: { conversationId: conv.id, id: row.id } });
  if (recipients.length) await publish(tx, { to: recipients, type: "inbox", data: { conversationId: conv.id } });
  // By id: with several senders in one chat at the same moment, "newest before my timestamp" could be someone else's message.
  const [msg] = await loadMessages(tx, user, conv.id, null, 1, row.id);
  return { ...msg, safetyNotice: screen.notice };
}

/**
 * Edits your own text message within MESSAGE_EDIT_MINUTES. The earlier text is
 * kept for moderators only (reports must still show what was sent).
 */
export async function editMessage(tx: Tx, user: SessionUser, id: string, body: string): Promise<Message> {
  const [m] = await tx<{ sender_id: string | null; conversation_id: string; kind: string; status: string; body: string; created_at: Date }[]>`
    select sender_id, conversation_id, kind, status, body, created_at from public.messages where id = ${id}`;
  if (!m) throw notFound("Message not found.");
  await conversationAccess(tx, user, m.conversation_id);
  if (m.sender_id !== user.id) throw forbidden("You can only edit your own messages.");
  if (m.status !== "visible" || m.kind !== "text") throw badRequest("Only text messages can be edited.");
  if (Date.now() - m.created_at.getTime() > MESSAGE_EDIT_MINUTES * 60_000) {
    throw badRequest(`Messages can only be edited in the first ${MESSAGE_EDIT_MINUTES} minutes.`);
  }
  const { chat } = await writeAccess(tx, user, m.conversation_id);
  if (body !== m.body) {
    const { flagged } = await checkText(body, { context: "message", isMinor: user.isMinor, accountCreatedAt: user.createdAt });
    const screen = await screenMessage(tx, user, m.conversation_id, body, chat);
    if (!flagged && screen.review) await queueReview(tx, user, id, screen.review);
    await tx`insert into public.message_edits (message_id, previous_body, reason) values (${id}, ${m.body}, 'edit')`;
    await tx`update public.messages set body = ${body}, edited_at = now() where id = ${id}`;
    if (flagged) await autoReport(tx, { type: "message", id, userId: user.id }, flagged);
    await publish(tx, { topic: `conv:${m.conversation_id}`, type: "message_edited", data: { id } });
  }
  const msg = await loadMessage(tx, user, id);
  if (!msg) throw notFound("Message not found.");
  return msg;
}

/** Sets (or with null, removes) your one reaction on a message. */
export async function reactToMessage(tx: Tx, user: SessionUser, id: string, emoji: MessageReaction | null) {
  const [m] = await tx<{ conversation_id: string; status: string; kind: string }[]>`
    select conversation_id, status, kind from public.messages where id = ${id}`;
  if (!m) throw notFound("Message not found.");
  await conversationAccess(tx, user, m.conversation_id);
  if (emoji) {
    if (m.status !== "visible" || m.kind === "system" || m.kind === "call") throw badRequest("You can't react to this message.");
    await writeAccess(tx, user, m.conversation_id);
    await tx`
      insert into public.message_reactions (message_id, user_id, emoji) values (${id}, ${user.id}, ${emoji})
      on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now()`;
  } else {
    await tx`delete from public.message_reactions where message_id = ${id} and user_id = ${user.id}`;
  }
  await publish(tx, { topic: `conv:${m.conversation_id}`, type: "reaction", data: { id, userId: user.id, emoji } });
}

/**
 * "… is typing": a short-lived signal to the people in the chat, never stored.
 * Not sent when the member hides their online status.
 */
export async function sendTyping(tx: Tx, user: SessionUser, conversationId: string): Promise<boolean> {
  const { conv } = await writeAccess(tx, user, conversationId);
  const [p] = await tx<{ show: boolean }[]>`
    select coalesce((select show_online from public.user_privacy_settings where user_id = ${user.id}), true) as show`;
  if (!p?.show) return false;
  await publish(tx, { topic: `conv:${conv.id}`, type: "typing", data: { userId: user.id, nickname: user.nickname } });
  return true;
}

/** Intro chats (Planet) need no friendship yet, but every other safety rule applies. */
function introMessageBlocker(p: Pair): string | null {
  if (p.blockedByMe) return "Unblock this member to message them.";
  if (p.blockedMe || p.targetStatus !== "active") return "You can't message this member.";
  if (!p.sameAgeGroup || p.targetNeedsGuardian) return "You can't message this member.";
  return null;
}

export async function ensureDirect(tx: Tx, user: SessionUser, otherId: string): Promise<string> {
  const pair = await pairInfo(tx, user, otherId);
  if (!pair) throw notFound("Member not found.");
  const blocker = directMessageBlocker(user, otherId, pair);
  if (blocker) throw forbidden(blocker);
  const key = [user.id, otherId].sort().join(":");
  const [existing] = await tx<{ id: string }[]>`select id from public.conversations where direct_key = ${key}`;
  if (existing) {
    await tx`update public.conversation_members set hidden = false where conversation_id = ${existing.id} and user_id = ${user.id}`;
    return existing.id;
  }
  // Both members can open the chat at the same moment: the second insert waits for the first,
  // then does nothing, and reads the chat the first one created (with both members already in it).
  const [c] = await tx<{ id: string }[]>`
    insert into public.conversations (kind, direct_key, created_by) values ('direct', ${key}, ${user.id})
    on conflict (direct_key) do nothing returning id`;
  if (!c) {
    const [raced] = await tx<{ id: string }[]>`select id from public.conversations where direct_key = ${key}`;
    if (!raced) throw notFound("Member not found.");
    await tx`update public.conversation_members set hidden = false where conversation_id = ${raced.id} and user_id = ${user.id}`;
    return raced.id;
  }
  await tx`insert into public.conversation_members (conversation_id, user_id, role) values (${c.id}, ${user.id}, 'member'), (${c.id}, ${otherId}, 'member')`;
  return c.id;
}
