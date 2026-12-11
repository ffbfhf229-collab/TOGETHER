"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import useSWR from "swr";
import { Globe2, Sparkles } from "lucide-react";
import { useRealtime } from "@/lib/realtime";
import type { PlanetState } from "@/lib/types";

const KEY = "tg-planet";
const EVENT = "tg-planet-change";

/** Remembers on this device that a Planet search or match is in progress. */
export function setPlanetActive(on: boolean) {
  if ((localStorage.getItem(KEY) === "1") === on) return;
  if (on) localStorage.setItem(KEY, "1");
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/**
 * While a Planet search runs and the member is elsewhere in the app, keeps the
 * search alive (heartbeat) and shows a small status pill that leads back.
 */
export function PlanetPill() {
  const path = usePathname();
  const active = useSyncExternalStore(subscribe, () => localStorage.getItem(KEY) === "1", () => false);
  const away = active && !path.startsWith("/friends");
  return away ? <Pill /> : null;
}

function Pill() {
  const { data, mutate } = useSWR<PlanetState>("/api/planet", {
    refreshInterval: (d) => (d?.status === "searching" ? 5000 : 0),
    onSuccess: (d) => setPlanetActive(d.status === "searching" || (d.status === "matched" && d.match?.status === "open")),
  });
  useRealtime("planet", () => void mutate());
  if (!data || (data.status !== "searching" && data.status !== "matched")) return null;
  const matched = data.status === "matched";
  return (
    <Link
      href="/friends"
      className="glass-panel glass-dark fixed right-4 bottom-[calc(var(--dock)+10px)] z-40 flex items-center gap-2 rounded-full px-4 py-2.5 text-callout font-semibold text-white transition hover:scale-[1.02] lg:bottom-6"
    >
      {matched ? <Sparkles className="size-4 text-accent-2" /> : <Globe2 className="size-4 animate-spin [animation-duration:4s]" />}
      {matched ? "It's a match! Say hi" : "Searching for a friend…"}
    </Link>
  );
}
