"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { motion } from "motion/react";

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
    <nav aria-label="Feed" className={cn("scrollbar-none flex max-w-full min-w-0 items-center gap-0.5 overflow-x-auto ", dark ? "rounded-full bg-black/35 p-0.5 backdrop-blur-md" : "-ml-2.5 sm:-ml-3.5")}>
      {TABS.map((t) => {
        const on = t.v === tab;
        return (
          <Link
            key={t.v}
            href={t.href}
            aria-current={on ? "page" : undefined}
            scroll={false}
            className={cn(
              "relative shrink-0 px-2.5 text-callout font-semibold whitespace-nowrap transition-colors duration-150 sm:px-3.5",
              dark
                ? on ? "rounded-full bg-white py-1.5 text-black" : "rounded-full py-1.5 text-white/75 hover:text-white"
                : on ? "py-3.5 text-fg" : "py-3.5 text-fg-3 hover:text-fg",
            )}
          >
            {t.label}
            {on && !dark && <motion.span layoutId="feed-tab" className="absolute inset-x-2.5 -bottom-px h-[3px] rounded-t-full bg-accent sm:inset-x-3.5" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
          </Link>
        );
      })}
    </nav>
  );
}
