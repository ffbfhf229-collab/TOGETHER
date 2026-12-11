import "server-only";
import { pool, type Tx } from "./db";

/**
 * Realtime fan-out through PostgreSQL LISTEN/NOTIFY: events are published in
 * the same transaction as the change (delivered only if it commits) and every
 * app instance relays them to its open Server-Sent-Event connections.
 */
export type RealtimeEvent = {
  /** Deliver to these members' personal streams. */
  to?: string[];
  /** Deliver to everyone watching a topic, e.g. "conv:<id>". */
  topic?: string;
  type: string;
  data?: Record<string, unknown>;
};

type Listener = (event: RealtimeEvent) => void;

const CHANNEL = "together_events";
const g = globalThis as unknown as {
  __rt?: { users: Map<string, Set<Listener>>; topics: Map<string, Set<Listener>>; started: Promise<void> | null };
};
const state = (g.__rt ??= { users: new Map(), topics: new Map(), started: null });

function dispatch(event: RealtimeEvent) {
  for (const id of event.to ?? []) state.users.get(id)?.forEach((l: Listener) => l(event));
  if (event.topic) state.topics.get(event.topic)?.forEach((l: Listener) => l(event));
}

function ensureListening() {
  state.started ??= pool()
    .listen(CHANNEL, (payload) => {
      try {
        dispatch(JSON.parse(payload) as RealtimeEvent);
      } catch {
        /* ignore malformed payloads */
      }
    })
    .then(() => undefined)
    .catch((e) => {
      state.started = null;
      console.error("[realtime] listen failed:", e);
    });
  return state.started;
}

/** Publishes an event when the surrounding transaction commits. */
export async function publish(tx: Tx, event: RealtimeEvent) {
  const payload = JSON.stringify(event);
  if (payload.length > 7900) throw new Error("realtime payload too large");
  await tx`select pg_notify(${CHANNEL}, ${payload})`;
}

function add(map: Map<string, Set<Listener>>, key: string, l: Listener) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key)!.add(l);
  return () => {
    const set = map.get(key);
    set?.delete(l);
    if (set && set.size === 0) map.delete(key);
  };
}

export async function subscribe(opts: { userId?: string; topics?: string[] }, l: Listener) {
  await ensureListening();
  const offs = [
    ...(opts.userId ? [add(state.users, opts.userId, l)] : []),
    ...(opts.topics ?? []).map((t) => add(state.topics, t, l)),
  ];
  return () => offs.forEach((off) => off());
}

/** True when the member has at least one open realtime connection here. */
export const isOnlineHere = (userId: string) => (state.users.get(userId)?.size ?? 0) > 0;
