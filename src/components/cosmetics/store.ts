"use client";

import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/client";
import type { Equipped } from "@/lib/shop";

// Which cosmetics a member has applied, for every avatar and name on screen.
// Ids asked for within the same moment travel in one request; answers are kept
// for a minute, so a feed full of the same people asks once.

const FRESH_MS = 60_000;
const BATCH_MS = 30;
const MAX_IDS = 100;
const NONE: Equipped = Object.freeze({});

const known = new Map<string, { value: Equipped; at: number }>();
const waiting = new Set<string>();
const asking = new Set<string>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

async function flush() {
  timer = null;
  const ids = [...waiting].slice(0, MAX_IDS);
  ids.forEach((id) => { waiting.delete(id); asking.add(id); });
  if (waiting.size) timer = setTimeout(flush, BATCH_MS);
  try {
    const { items } = await api<{ items: Record<string, Equipped> }>(`/api/cosmetics?ids=${ids.join(",")}`);
    const at = Date.now();
    ids.forEach((id) => known.set(id, { value: items[id] ?? NONE, at }));
    emit();
  } catch {
    // Decoration only: without an answer avatars stay plain and the next screen asks again.
  } finally {
    ids.forEach((id) => asking.delete(id));
  }
}

function want(id: string) {
  const hit = known.get(id);
  if ((hit && Date.now() - hit.at < FRESH_MS) || waiting.has(id) || asking.has(id)) return;
  waiting.add(id);
  timer ??= setTimeout(flush, BATCH_MS);
}

/** Puts a known answer in place, e.g. right after the member changed their own look. */
export function primeCosmetics(userId: string, value: Equipped) {
  known.set(userId, { value, at: Date.now() });
  emit();
}

export function useCosmetics(userId?: string | null): Equipped {
  const value = useSyncExternalStore(subscribe, () => (userId ? known.get(userId)?.value ?? NONE : NONE), () => NONE);
  useEffect(() => { if (userId) want(userId); }, [userId]);
  return value;
}
