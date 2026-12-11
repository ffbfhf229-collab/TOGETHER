import "server-only";
import type { Tx } from "./db";
import { asSystem } from "./db";
import type { SessionUser } from "./auth";
import { publish } from "./realtime";
import { notify } from "./notify";
import { conversationAccess } from "./chats";
import { pairInfo, directMessageBlocker } from "./safety";
import { mediaUrl } from "./storage";
import { badRequest, forbidden, notFound } from "./errors";

/**
 * One-to-one voice and video calls between friends.
 *
 * Media flows peer-to-peer over WebRTC (DTLS-SRTP encrypted); this server only
 * relays the call state and the signalling messages (SDP offers/answers and
 * ICE candidates) over the realtime stream. Calls are never recorded. A call
 * that isn't answered within 45 seconds counts as missed.
 */
export const RING_SECONDS = 45;

export type CallKind = "audio" | "video";
export type CallStatus = "ringing" | "active" | "ended" | "declined" | "missed" | "failed";
export type CallInfo = {
  id: string;
  conversationId: string;
  kind: CallKind;
  status: CallStatus;
  callerId: string;
  calleeId: string;
  createdAt: string;
  answeredAt: string | null;
  peer: { id: string; nickname: string; avatarUrl: string | null };
};

type CallRow = {
  id: string; conversation_id: string; caller_id: string; callee_id: string; kind: CallKind; status: CallStatus;
  created_at: Date; answered_at: Date | null; ended_at: Date | null;
};

async function toInfo(tx: Tx, c: CallRow, viewerId: string): Promise<CallInfo> {
  const peerId = c.caller_id === viewerId ? c.callee_id : c.caller_id;
  const [p] = await tx<{ nickname: string; avatar_id: string | null }[]>`select nickname, avatar_id from public.profiles where user_id = ${peerId}`;
  return {
    id: c.id,
    conversationId: c.conversation_id,
    kind: c.kind,
    status: c.status,
    callerId: c.caller_id,
    calleeId: c.callee_id,
    createdAt: c.created_at.toISOString(),
    answeredAt: c.answered_at?.toISOString() ?? null,
    peer: { id: peerId, nickname: p?.nickname ?? "Member", avatarUrl: mediaUrl(p?.avatar_id ?? null) },
  };
}

export async function startCall(tx: Tx, user: SessionUser, conversationId: string, kind: CallKind): Promise<CallInfo> {
  if (user.needsGuardian) throw forbidden("Calls need your parent's or guardian's consent first.");
  const { conv } = await conversationAccess(tx, user, conversationId);
  if (conv.kind !== "direct" || conv.closed_at) throw badRequest("Calls are available in one-to-one chats with friends.");
  const [other] = await tx<{ user_id: string }[]>`select user_id from public.conversation_members where conversation_id = ${conv.id} and user_id <> ${user.id}`;
  if (!other) throw forbidden("This member is no longer available.");
  const pair = await pairInfo(tx, user, other.user_id);
  const blocker = pair ? directMessageBlocker(user, other.user_id, pair) : "This member is no longer available.";
  if (blocker) throw forbidden(blocker);
  if (!pair?.isFriend) throw forbidden("You can call friends only.");

  const busy = await asSystem((s) => s<{ caller_id: string; callee_id: string }[]>`
    select caller_id, callee_id from public.calls
     where status in ('ringing', 'active') and created_at > now() - interval '6 hours'
       and (caller_id in (${user.id}, ${other.user_id}) or callee_id in (${user.id}, ${other.user_id}))`);
  if (busy.some((b) => b.caller_id === user.id || b.callee_id === user.id)) throw badRequest("You're already in a call.");

  const [c] = await tx<CallRow[]>`
    insert into public.calls (conversation_id, caller_id, callee_id, kind, status)
    values (${conv.id}, ${user.id}, ${other.user_id}, ${kind}, ${busy.length ? "missed" : "ringing"})
    returning *`;
  if (busy.length) {
    await asSystem(async (s) => {
      await callMessage(s, c, "busy");
      await notify(s, { userId: other.user_id, type: "call_missed", actorId: user.id, entityType: "conversation", entityId: conv.id, data: { kind } });
    }, user.id);
    throw badRequest("They're in another call right now. We let them know you called.");
  }
  const info = await toInfo(tx, c, other.user_id);
  await publish(tx, { to: [other.user_id], type: "call_incoming", data: { call: info } });
  return toInfo(tx, c, user.id);
}

async function loadCall(tx: Tx, user: SessionUser, id: string) {
  const [c] = await tx<CallRow[]>`select * from public.calls where id = ${id}`;
  if (!c || (c.caller_id !== user.id && c.callee_id !== user.id)) throw notFound("Call not found.");
  return c;
}

export async function getCall(tx: Tx, user: SessionUser, id: string) {
  return toInfo(tx, await loadCall(tx, user, id), user.id);
}

export async function updateCall(tx: Tx, user: SessionUser, id: string, action: "accept" | "decline" | "cancel" | "end" | "fail"): Promise<CallInfo> {
  const c = await loadCall(tx, user, id);
  const isCallee = c.callee_id === user.id;
  let next: CallStatus | null = null;
  if (action === "accept") {
    if (!isCallee || c.status !== "ringing") throw badRequest(c.status === "ringing" ? "Only the person called can answer." : "This call has ended.");
    if (Date.now() - c.created_at.getTime() > RING_SECONDS * 1000) {
      await finish(tx, c, "missed", user.id);
      throw badRequest("This call has ended.");
    }
    const [u] = await tx<CallRow[]>`update public.calls set status = 'active', answered_at = now() where id = ${id} and status = 'ringing' returning *`;
    if (!u) throw badRequest("This call has ended.");
    await publish(tx, { to: [c.caller_id, c.callee_id], type: "call_state", data: { callId: id, status: "active" } });
    return toInfo(tx, u, user.id);
  }
  if (action === "decline") next = c.status === "ringing" && isCallee ? "declined" : null;
  if (action === "cancel") next = c.status === "ringing" && !isCallee ? "missed" : null;
  if (action === "end") next = c.status === "active" ? "ended" : c.status === "ringing" ? (isCallee ? "declined" : "missed") : null;
  if (action === "fail") next = c.status === "active" || c.status === "ringing" ? "failed" : null;
  if (!next) return toInfo(tx, c, user.id);
  const done = await finish(tx, c, next, user.id);
  return toInfo(tx, done, user.id);
}

async function finish(tx: Tx, c: CallRow, status: CallStatus, actorId: string): Promise<CallRow> {
  const [u] = await tx<CallRow[]>`
    update public.calls set status = ${status}, ended_at = now() where id = ${c.id} and status in ('ringing', 'active') returning *`;
  if (!u) return c;
  await publish(tx, { to: [c.caller_id, c.callee_id], type: "call_state", data: { callId: c.id, status } });
  await asSystem(async (s) => {
    await callMessage(s, u, status);
    if (status === "missed") {
      await notify(s, { userId: c.callee_id, type: "call_missed", actorId: c.caller_id, entityType: "conversation", entityId: c.conversation_id, data: { kind: c.kind } });
    }
  }, actorId);
  return u;
}

/** Leaves a record of the call in the chat ("Missed voice call", "Video call · 3:12"). */
async function callMessage(tx: Tx, c: CallRow, outcome: CallStatus | "busy") {
  const label = c.kind === "video" ? "video call" : "voice call";
  let body: string;
  if (outcome === "ended" && c.answered_at && c.ended_at) {
    const sec = Math.max(1, Math.round((c.ended_at.getTime() - c.answered_at.getTime()) / 1000));
    body = `${label[0].toUpperCase()}${label.slice(1)} · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  } else if (outcome === "declined") body = `Declined ${label}`;
  else if (outcome === "failed") body = `${label[0].toUpperCase()}${label.slice(1)} couldn't connect`;
  else body = `Missed ${label}`;
  await tx`insert into public.messages (conversation_id, sender_id, kind, body) values (${c.conversation_id}, ${c.caller_id}, 'call', ${body})`;
  await publish(tx, { topic: `conv:${c.conversation_id}`, type: "message", data: { conversationId: c.conversation_id } });
  await publish(tx, { to: [c.caller_id, c.callee_id], type: "inbox", data: { conversationId: c.conversation_id } });
}

/** Relays one WebRTC signalling message to the other participant. */
export async function relaySignal(tx: Tx, user: SessionUser, id: string, payload: Record<string, unknown>) {
  const c = await loadCall(tx, user, id);
  if (c.status !== "ringing" && c.status !== "active") throw badRequest("This call has ended.");
  const to = c.caller_id === user.id ? c.callee_id : c.caller_id;
  const json = JSON.stringify(payload);
  if (json.length < 6000) {
    await publish(tx, { to: [to], type: "call_signal", data: { callId: id, payload } });
  } else {
    const [row] = await tx<{ id: string }[]>`
      insert into public.call_signals (call_id, from_user, to_user, payload) values (${id}, ${user.id}, ${to}, ${tx.json(payload as never)}) returning id`;
    await publish(tx, { to: [to], type: "call_signal", data: { callId: id, signalId: String(row.id) } });
  }
}

export async function takeSignal(tx: Tx, user: SessionUser, signalId: number) {
  const [row] = await tx<{ payload: unknown }[]>`delete from public.call_signals where id = ${signalId} and to_user = ${user.id} returning payload`;
  return row?.payload ?? null;
}

/** The member's ringing or active call, if any (e.g. after a page reload). */
export async function currentCall(tx: Tx, user: SessionUser): Promise<CallInfo | null> {
  const [c] = await tx<CallRow[]>`
    select * from public.calls
     where (caller_id = ${user.id} or callee_id = ${user.id})
       and ((status = 'ringing' and created_at > now() - make_interval(secs => ${RING_SECONDS}))
         or (status = 'active' and created_at > now() - interval '6 hours'))
     order by created_at desc limit 1`;
  return c ? toInfo(tx, c, user.id) : null;
}

/** Housekeeping: unanswered calls become missed; forgotten active calls end. */
export async function expireCalls(tx: Tx) {
  const stale = await tx<CallRow[]>`
    select * from public.calls
     where (status = 'ringing' and created_at < now() - make_interval(secs => ${RING_SECONDS}))
        or (status = 'active' and created_at < now() - interval '6 hours')
     limit 200`;
  for (const c of stale) await finish(tx, c, c.status === "ringing" ? "missed" : "ended", c.caller_id);
}
