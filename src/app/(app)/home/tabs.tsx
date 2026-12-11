"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";

/** The list tabs of the feed (Videos is its own full-screen page). */
import type { FeedTab } from "./feed-tabs";
export type { FeedTab, ListTab } from "./feed-tabs";

const TABS: { v: FeedTab; label: string; href: string }[] = [
  { v: "foryou", label: "For you", href: "/home" },
  { v: "following", label: "Following", href: "/home?tab=following" },
  { v: "nearby", label: "Nearby", href: "/home?tab=nearby" },
  { v: "trending", label: "Trending", href: "/home?tab=trending" },
  { v: "videos", label: "Videos", href: "/home/videos" },
];

/** For you / Following / Nearby / Trending / Videos switcher used on both feed screens. Scrolls sideways on narrow phones. */
export function FeedTabs({ tab, dark }: { tab: FeedTab; dark?: boolean }) {
  return (
    <nav aria-label="Feed" className={cn("scrollbar-none flex max-w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-[12px] p-0.5", dark ? "bg-black/35 backdrop-blur-md" : "bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]")}>
      {TABS.map((t) => {
        const on = t.v === tab;
        return (
          <Link
            key={t.v}
            href={t.href}
            aria-current={on ? "page" : undefined}
            scroll={false}
            className={cn(
              "shrink-0 rounded-[10px] px-2.5 py-1.5 text-callout font-semibold whitespace-nowrap transition-colors duration-150 sm:px-3.5",
              dark
                ? on ? "bg-white text-black" : "text-white/75 hover:text-white"
                : on ? "bg-surface-3 text-fg shadow-[inset_0_1px_0_var(--highlight)]" : "text-fg-3 hover:text-fg",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
