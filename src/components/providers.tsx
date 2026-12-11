"use client";

import { createContext, useContext, type ReactNode } from "react";
import useSWR, { SWRConfig, useSWRConfig } from "swr";
import { useRouter } from "next/navigation";
import { MotionConfig } from "motion/react";
import { ApiError, fetcher } from "@/lib/client";
import { ToastProvider } from "./ui/toast";
import { useRealtime } from "@/lib/realtime";
import type { ConversationItem, Me } from "@/lib/types";
import type { Preferences } from "@/lib/preferences";
import { useAppearance } from "./theme";

const MeCtx = createContext<{ me: Me | null; refresh: () => Promise<unknown> }>({ me: null, refresh: async () => null });

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SWRConfig
      value={{
        fetcher,
        revalidateOnFocus: true,
        dedupingInterval: 1500,
        shouldRetryOnError: (e) => !(e instanceof ApiError && e.status > 0 && e.status < 500),
      }}
    >
      <Motion>
        <ToastProvider>{children}</ToastProvider>
      </Motion>
    </SWRConfig>
  );
}

/** Animations follow Settings → Appearance → Motion (default: the system setting). */
function Motion({ children }: { children: ReactNode }) {
  const { motion } = useAppearance();
  return <MotionConfig reducedMotion={motion === "reduced" ? "always" : motion === "full" ? "never" : "user"}>{children}</MotionConfig>;
}

export function MeProvider({ initial, children }: { initial: Me | null; children: ReactNode }) {
  const { data, mutate } = useSWR<{ user: Me | null }>("/api/auth/me", { fallbackData: { user: initial }, revalidateOnMount: false });
  return <MeCtx.Provider value={{ me: data?.user ?? null, refresh: () => mutate() }}>{children}</MeCtx.Provider>;
}

export const useMe = () => useContext(MeCtx);

/** The signed-in member (inside the app shell this is never null). */
export function useUser(): Me {
  const { me } = useContext(MeCtx);
  if (!me) throw new Error("useUser outside the signed-in app");
  return me;
}

export type Badges = { notifications: number; messages: number; friendRequests: number };

export function useBadges() {
  const { data, mutate } = useSWR<Badges>("/api/badges", { refreshInterval: 60_000 });
  return { badges: data ?? { notifications: 0, messages: 0, friendRequests: 0 }, refresh: mutate };
}

/** Keeps badges and lists fresh from the live stream. */
export function LiveUpdates() {
  const { mutate, cache } = useSWRConfig();
  const router = useRouter();
  const { data: prefs } = useSWR<{ preferences: Preferences }>("/api/settings/preferences", { revalidateOnFocus: false });
  const refreshBadges = () => mutate("/api/badges");
  useRealtime("notification", (d: { type?: string }) => {
    refreshBadges();
    mutate((k) => typeof k === "string" && k.startsWith("/api/notifications"));
    if (d?.type === "friend_request" || d?.type === "friend_accepted") mutate((k) => typeof k === "string" && k.startsWith("/api/friends"));
    if (d?.type === "subscription") mutate("/api/auth/me");
  });
  useRealtime("inbox", (d: { conversationId?: string }) => {
    refreshBadges();
    mutate("/api/conversations");
    // Desktop alert while TOGETHER is in the background (Settings → Notifications → Messages).
    if (!d?.conversationId || !document.hidden || !("Notification" in window) || Notification.permission !== "granted") return;
    if (prefs?.preferences.notify.messages === false) return;
    const list = cache.get("/api/conversations")?.data as { items?: ConversationItem[] } | undefined;
    const conv = list?.items?.find((c) => c.id === d.conversationId);
    if (conv?.muted) return;
    try {
      const n = new Notification(conv ? `New message · ${conv.title}` : "New message on TOGETHER", { body: "Open TOGETHER to read it.", tag: `msg-${d.conversationId}`, icon: "/icons/app-original-192.png" });
      n.onclick = () => {
        window.focus();
        router.push(`/chats/${d.conversationId}`);
      };
    } catch {
      /* notifications unavailable */
    }
  });
  useRealtime("account", () => {
    void mutate("/api/auth/me");
    void mutate("/api/account/guardian");
    router.refresh();
  });
  useRealtime("__reconnect", () => refreshBadges());
  return null;
}
