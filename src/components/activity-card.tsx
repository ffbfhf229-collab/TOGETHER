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
    <article className="frame lift group relative flex h-full flex-col overflow-hidden">
      {cover && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover.url} alt="" loading="lazy" decoding="async" className="h-32 w-full object-cover" />
      )}
      <div className="flex flex-1 flex-col gap-3 p-4">
        <p className="flex min-h-6 items-center justify-between gap-2 text-caption font-semibold text-fg-2">
          {post.category ? (
            <span className="inline-flex items-center gap-1.5">
              <span style={{ color }} className="inline-flex"><InterestIcon name={post.category.icon} className="size-4" /></span>
              {post.category.name}
            </span>
          ) : <span />}
          <span className="text-fg-3">{post.status === "closed" ? "Closed" : post.promoted ? "Promoted" : null}</span>
        </p>
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-title-3 font-semibold transition-colors group-hover:text-accent">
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
              <div className="h-full rounded-full transition-[width] duration-700 ease-[var(--ease-out-expo)]" style={{ width: `${Math.max(fill * 100, 4)}%`, background: "var(--accent-fill)" }} />
            </div>
          </div>
        )}
        <div className="relative z-10 mt-auto flex items-center justify-between gap-2 pt-1">
          <Link href={`/u/${post.author.nickname}`} className="tap flex min-w-0 items-center gap-2 rounded-full text-caption text-fg-2 hover:text-fg">
            <Avatar src={post.author.avatarUrl} name={post.author.nickname} userId={post.author.id} size={26} />
            <span className="truncate">{post.viewer.isAuthor ? "You host" : <>Hosted by <span className="font-semibold text-fg">{post.author.nickname}</span></>}</span>
          </Link>
          <TeamAction ctl={ctl} />
        </div>
      </div>
    </article>
  );
}
