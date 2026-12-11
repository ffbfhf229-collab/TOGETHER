"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarClock, MapPin, Users } from "lucide-react";
import { Avatar, InterestIcon } from "./ui/core";
import { TeamAction } from "./post/team";
import { usePost } from "./post/use-post";
import { cn } from "@/lib/cn";
import { dateTime } from "@/lib/format";
import type { Post } from "@/lib/types";

/** One activity: what, when, where, how many spots, who hosts, and the join button. */
export function ActivityCard({ post: initial }: { post: Post }) {
  const ctl = usePost(initial);
  const { post } = ctl;
  const t = post.team!;
  const color = post.category?.color ?? "var(--accent)";
  const cover = post.media.find((m) => m.kind === "image");
  const left = t.spots !== null ? Math.max(0, t.spots - post.counts.accepted) : null;
  const fill = t.spots ? Math.min(1, post.counts.accepted / t.spots) : 0;
  const [now] = useState(() => Date.now());
  const started = t.eventAt ? new Date(t.eventAt).getTime() < now : false;
  return (
    <article className="surface lift group relative flex h-full flex-col overflow-hidden rounded-[var(--radius-card)]">
      <div className="relative h-24 overflow-hidden" style={cover ? undefined : { background: `radial-gradient(120% 140% at 0% 0%, color-mix(in srgb, ${color} 34%, transparent), transparent 60%), radial-gradient(120% 140% at 100% 100%, color-mix(in srgb, var(--violet) 22%, transparent), transparent 65%), var(--surface-2)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {cover && <img src={cover.url} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-[var(--ease-out-expo)] group-hover:scale-[1.03]" />}
        {cover && <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,transparent_30%,rgba(5,6,9,0.55))]" />}
        <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          {post.category ? (
            <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--bg)_72%,transparent)] px-2.5 text-micro font-semibold backdrop-blur-md">
              <span style={{ color }} className="inline-flex"><InterestIcon name={post.category.icon} className="size-3.5" /></span>
              {post.category.name}
            </span>
          ) : <span />}
          {post.promoted && <span className="rounded-full bg-[color-mix(in_srgb,var(--bg)_72%,transparent)] px-2 py-1 text-micro font-semibold text-fg-2 backdrop-blur-md">Promoted</span>}
          {post.status === "closed" && <span className="rounded-full bg-[color-mix(in_srgb,var(--bg)_72%,transparent)] px-2 py-1 text-micro font-semibold text-fg-2 backdrop-blur-md">Closed</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-title-3 font-semibold">
            <Link href={`/post/${post.id}`} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{post.title ?? t.activity ?? "Activity"}</Link>
          </h3>
          <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-caption text-fg-2">
            {t.eventAt && <span className={cn("inline-flex items-center gap-1", started && "text-fg-3")}><CalendarClock className="size-3.5" />{dateTime(t.eventAt)}</span>}
            {!t.eventAt && t.scheduleText && <span className="inline-flex items-center gap-1"><CalendarClock className="size-3.5" />{t.scheduleText}</span>}
            {post.city && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{post.city}</span>}
          </p>
        </div>
        {t.spots !== null && (
          <div>
            <div className="flex items-center justify-between text-micro font-semibold text-fg-3">
              <span className="inline-flex items-center gap-1"><Users className="size-3.5" />{post.counts.accepted} of {t.spots} joined</span>
              <span className={cn(left === 0 && "text-warning")}>{left === 0 ? "Full" : `${left} ${left === 1 ? "spot" : "spots"} left`}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3" role="presentation">
              <div className="h-full rounded-full transition-[width] duration-700 ease-[var(--ease-out-expo)]" style={{ width: `${Math.max(fill * 100, 4)}%`, background: color }} />
            </div>
          </div>
        )}
        <div className="relative z-10 mt-auto flex items-center justify-between gap-2 border-t border-line pt-3">
          <Link href={`/u/${post.author.nickname}`} className="flex min-w-0 items-center gap-2 rounded-full text-caption text-fg-2 hover:text-fg">
            <Avatar src={post.author.avatarUrl} name={post.author.nickname} size={26} />
            <span className="truncate">{post.viewer.isAuthor ? "You host" : <>Hosted by <span className="font-semibold text-fg">{post.author.nickname}</span></>}</span>
          </Link>
          <TeamAction ctl={ctl} />
        </div>
      </div>
    </article>
  );
}
