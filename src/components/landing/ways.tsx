"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";

/** The four intents a new member picks from during onboarding, with a photo that follows the pointer or the focus. */
const WAYS = [
  { title: "Find friends", text: "People nearby who like what you like. Not a dating app.", src: "/landing/social_friends.webp", focus: "50% 30%" },
  { title: "Join a club", text: "Verified clubs with real schedules, members and events.", src: "/landing/club_football_training.webp", focus: "50% 40%" },
  { title: "Create a club", text: "Apply with your documents. We check them before you go public.", src: "/landing/club_music_band.webp", focus: "50% 50%" },
  { title: "Start a community", text: "Channels, voice rooms and events for your crowd.", src: "/landing/gaming_squad_pc.webp", focus: "40% 50%" },
] as const;

export function Ways() {
  const [active, setActive] = useState(0);
  return (
    <div className="grid gap-x-16 lg:grid-cols-[1.15fr_1fr]">
      <ul>
        {WAYS.map((w, i) => (
          <li key={w.title} className="border-t border-line last:border-b">
            <Link
              href="/signup"
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              className="group flex items-center gap-4 py-5 lg:py-7"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={w.src} alt="" loading="lazy" decoding="async" className="size-18 shrink-0 rounded-field object-cover lg:hidden" style={{ objectPosition: w.focus }} />
              <span className="min-w-0 flex-1">
                <span className={cn("block font-display text-[26px] leading-tight font-extrabold tracking-[-0.035em] transition-colors duration-300 sm:text-[34px] lg:text-[44px]", active !== i && "lg:text-fg-3")}>{w.title}</span>
                <span className="mt-1 block text-callout text-fg-2 sm:text-body">{w.text}</span>
              </span>
              <ArrowRight aria-hidden className="size-5 shrink-0 text-fg-3 transition-transform duration-300 ease-[var(--ease-out-expo)] group-hover:translate-x-1 group-hover:text-fg lg:size-6" />
            </Link>
          </li>
        ))}
      </ul>
      <div aria-hidden className="relative hidden overflow-hidden rounded-sheet bg-surface-2 lg:block">
        {WAYS.map((w, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={w.src}
            src={w.src}
            alt=""
            loading="lazy"
            decoding="async"
            className={cn("absolute inset-0 size-full object-cover transition-[opacity,scale] duration-700 ease-[var(--ease-out-expo)]", active === i ? "scale-100 opacity-100" : "scale-[1.04] opacity-0")}
            style={{ objectPosition: w.focus }}
          />
        ))}
      </div>
    </div>
  );
}
