"use client";

import { useMemo, useSyncExternalStore } from "react";
import { Megaphone, Wrench, X } from "lucide-react";
import type { Announcement } from "@/server/platform";

const KEY = "together.dismissedAnnouncements";

const DISMISSED_EVENT = "together:announcements-dismissed";
let dismissedMemory = "[]";
function readDismissed() {
  try { return localStorage.getItem(KEY) ?? dismissedMemory; } catch { return dismissedMemory; }
}
function writeDismissed(value: string) {
  dismissedMemory = value;
  try { localStorage.setItem(KEY, value); } catch { /* Keep this visit's choice in memory. */ }
  window.dispatchEvent(new Event(DISMISSED_EVENT));
}
function subscribeDismissed(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(DISMISSED_EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(DISMISSED_EVENT, notify);
  };
}

/**
 * Notices the owner publishes from TOGETHER ADMIN: maintenance mode and in-app
 * announcements. Announcements can be dismissed; the choice is kept on this device.
 */
export function PlatformNotice({ maintenance, announcements }: { maintenance: { on: boolean; message: string }; announcements: Announcement[] }) {
  const stored = useSyncExternalStore(subscribeDismissed, readDismissed, () => null);
  const dismissed = useMemo<string[] | null>(() => {
    if (stored === null) return null;
    try {
      const value = JSON.parse(stored);
      return Array.isArray(value) ? value.filter((x) => typeof x === "string").slice(-50) : [];
    } catch { return []; }
  }, [stored]);
  const dismiss = (id: string) => {
    const next = [...(dismissed ?? []), id].slice(-50);
    writeDismissed(JSON.stringify(next));
  };
  // Wait for localStorage before showing announcements, so a dismissed one doesn't flash.
  const visible = dismissed ? announcements.filter((a) => !dismissed.includes(a.id)) : [];
  if (!maintenance.on && visible.length === 0) return null;
  const tone = { info: "bg-accent-soft", success: "bg-success-soft", warning: "bg-warning-soft", critical: "bg-danger-soft" } as const;
  const iconTone = { info: "text-accent", success: "text-success", warning: "text-warning", critical: "text-danger" } as const;
  return (
    <div data-testid="platform-notice">
      {maintenance.on && (
        <div role="status" className="border-b border-line bg-warning-soft text-fg">
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5 text-caption leading-snug sm:px-6">
            <Wrench className="size-[18px] shrink-0 text-warning" aria-hidden />
            <span className="flex-1">{maintenance.message || "TOGETHER is undergoing maintenance. You can keep browsing; changes are paused for a few minutes."}</span>
          </div>
        </div>
      )}
      {visible.map((a) => (
        <div key={a.id} role="status" className={`border-b border-line ${tone[a.level]} text-fg`}>
          <div className="mx-auto flex max-w-5xl items-start gap-3 px-4 py-2.5 text-caption leading-snug sm:px-6">
            <Megaphone className={`mt-0.5 size-[18px] shrink-0 ${iconTone[a.level]}`} aria-hidden />
            <p className="min-w-0 flex-1">
              <strong className="font-semibold">{a.title}</strong>
              {a.body && <span className="text-fg-2"> · {a.body}</span>}
            </p>
            <button
              type="button"
              onClick={() => dismiss(a.id)}
              className="-m-1 shrink-0 rounded-lg p-1 text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
              aria-label={`Dismiss announcement: ${a.title}`}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
