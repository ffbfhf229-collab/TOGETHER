"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Bookmark, Hash, Heart, MapPin, MessageCircle, Send, ShieldCheck } from "lucide-react";
import { Avatar, InterestIcon, PlanBadge, StaffBadge } from "../ui/core";
import { ShareDialog } from "../share";
import { cn } from "@/lib/cn";
import { compact, hueOf, timeAgo } from "@/lib/format";
import type { Post } from "@/lib/types";
import { usePost } from "./use-post";
import { PostMedia } from "./media";
import { TeamAction, TeamFacts } from "./team";
import { CommentsSheet } from "./comments";
import { PostMenu } from "./post-menu";
import { PostBadges } from "./post-card";
import { trackView } from "./views";

/** One full-screen post in the vertical home feed. */
export function FeedItem({ post: initial, index, active, onActive, onGone, muted, onToggleMute }: {
  post: Post; index: number; active: boolean; onActive: (i: number) => void; onGone: (id: string) => void; muted: boolean; onToggleMute: () => void;
}) {
  const ctl = usePost(initial, onGone);
  const { post, setPost } = ctl;
  const ref = useRef<HTMLElement>(null);
  const [comments, setComments] = useState(false);
  const [share, setShare] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && onActive(index), { threshold: 0.6 });
    io.observe(el);
    return () => io.disconnect();
  }, [index, onActive]);

  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => trackView(post.id), 1200);
    return () => clearTimeout(t);
  }, [active, post.id]);

  const doubleLike = () => {
    setBurst((b) => b + 1);
    if (!post.viewer.liked) void ctl.toggleLike();
  };
  const hasMedia = post.media.length > 0;
  const hue = hueOf(post.id);
  const rail = (dark: boolean) => (
    <>
      <RailButton dark={dark} label="Like" active={post.viewer.liked} activeClass="text-[#ff4d6d]" onClick={ctl.toggleLike} count={post.counts.likes}>
        <motion.span key={String(post.viewer.liked)} initial={{ scale: post.viewer.liked ? 0.5 : 1 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 14 }} className="inline-flex">
          <Heart className="size-[26px]" fill={post.viewer.liked ? "currentColor" : "none"} />
        </motion.span>
      </RailButton>
      <RailButton dark={dark} label="Comments" onClick={() => setComments(true)} count={post.counts.comments}><MessageCircle className="size-[26px]" /></RailButton>
      <RailButton dark={dark} label={post.viewer.saved ? "Saved" : "Save"} active={post.viewer.saved} activeClass="text-[#ffc94d]" onClick={ctl.toggleSave} count={post.counts.saves}>
        <Bookmark className="size-[26px]" fill={post.viewer.saved ? "currentColor" : "none"} />
      </RailButton>
      <RailButton dark={dark} label="Share" onClick={() => setShare(true)} count={post.counts.shares}><Send className="size-[26px]" /></RailButton>
      <PostMenu ctl={ctl} side="top" dark={dark} className={dark ? undefined : "[&>button]:size-12 [&>button]:bg-surface-2"} />
    </>
  );

  return (
    <section ref={ref} className="snap-item relative flex h-full w-full items-center justify-center lg:py-5" aria-label={`Post by ${post.author.nickname}`}>
      <div className="relative h-full w-full lg:w-[min(480px,calc((var(--video)-40px)*0.62))]">
        <div className="relative h-full w-full overflow-hidden bg-neutral-950 text-white lg:rounded-[28px] lg:shadow-pop">
          {/* Stage */}
          {hasMedia ? (
            <PostMedia media={post.media} immersive active={active} muted={muted} onToggleMute={onToggleMute} onDoubleTap={doubleLike} />
          ) : (
            <div
              onDoubleClick={doubleLike}
              className="flex size-full items-center px-7 pt-24 pb-64"
              style={{ background: `radial-gradient(120% 80% at 20% 10%, hsl(${hue} 70% 34%), transparent 60%), radial-gradient(100% 80% at 90% 90%, hsl(${(hue + 60) % 360} 75% 28%), transparent 60%), #07080c` }}
            >
              {post.team ? (
                <div>
                  <span className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-white/12 backdrop-blur">
                    {post.category ? <InterestIcon name={post.category.icon} className="size-7" /> : <ShieldCheck className="size-7" />}
                  </span>
                  <p className="font-display text-[34px] leading-[1.05] font-semibold tracking-tight text-balance">{post.title}</p>
                </div>
              ) : (
                <p className={cn("font-display font-semibold tracking-tight text-balance break-words", (post.title ?? post.body).length > 160 ? "text-2xl leading-snug" : "text-[32px] leading-[1.12]")}>
                  {post.title ?? post.body}
                </p>
              )}
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/55 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%] bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

          <AnimatePresence>
            {burst > 0 && (
              <motion.span
                key={burst}
                initial={{ opacity: 0, scale: 0.4 }}
                animate={{ opacity: [0, 1, 1, 0], scale: [0.4, 1.15, 1, 1.3] }}
                transition={{ duration: 0.9, times: [0, 0.25, 0.6, 1] }}
                className="pointer-events-none absolute inset-0 flex items-center justify-center text-[#ff4d6d] drop-shadow-2xl"
              >
                <Heart className="size-28" fill="currentColor" />
              </motion.span>
            )}
          </AnimatePresence>

          {/* Info */}
          <div className="absolute inset-x-0 bottom-0 z-10 pr-20 pb-[calc(env(safe-area-inset-bottom)+84px)] pl-4 lg:pr-5 lg:pb-6 lg:pl-5">
            <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
              <PostBadges post={post} dark />
              {post.club && <Link href={`/clubs/${post.club.slug}`} className="inline-flex h-6 items-center gap-1 rounded-full bg-white/15 px-2 text-micro font-semibold backdrop-blur"><ShieldCheck className="size-3" />{post.club.name}</Link>}
              {post.community && <Link href={`/communities/${post.community.slug}`} className="inline-flex h-6 items-center gap-1 rounded-full bg-white/15 px-2 text-micro font-semibold backdrop-blur"><Hash className="size-3" />{post.community.name}</Link>}
              {post.category && <span className="inline-flex h-6 items-center gap-1 rounded-full bg-white/15 px-2 text-micro font-semibold backdrop-blur"><InterestIcon name={post.category.icon} className="size-3" />{post.category.name}</span>}
            </div>
            <div className="flex items-center gap-2.5">
              <Link href={`/u/${post.author.nickname}`} className="shrink-0"><Avatar src={post.author.avatarUrl} name={post.author.nickname} size={38} className="ring-2 ring-white/70" /></Link>
              <div className="min-w-0">
                <Link href={`/u/${post.author.nickname}`} className="tap flex items-center gap-1 text-body font-semibold drop-shadow">
                  <span className="truncate">{post.author.nickname}</span>
                  <PlanBadge plan={post.author.plan} />
                  <StaffBadge role={post.author.role} />
                </Link>
                <p className="flex items-center gap-1 text-micro text-white/70">
                  {timeAgo(post.createdAt)}
                  {post.city && <><span>·</span><MapPin className="size-3" />{post.city}</>}
                </p>
              </div>
              {!post.viewer.isAuthor && (
                <button
                  type="button"
                  onClick={ctl.toggleFollow}
                  className={cn("ml-1 h-8 shrink-0 rounded-full border px-3.5 text-caption font-semibold transition", post.viewer.followingAuthor ? "border-white/30 text-white/80" : "border-white bg-white text-black")}
                >
                  {post.viewer.followingAuthor ? "Following" : "Follow"}
                </button>
              )}
            </div>
            {(hasMedia || post.team) && post.title && !(!hasMedia && post.team) && <h2 className="mt-3 text-lg leading-snug font-semibold drop-shadow">{post.title}</h2>}
            {(hasMedia || post.team || post.title) && post.body && (
              <button type="button" onClick={() => setExpanded((x) => !x)} className="mt-1.5 block text-left">
                <p className={cn("text-callout leading-relaxed break-words whitespace-pre-wrap text-white/90 drop-shadow", expanded ? "max-h-[38dvh] overflow-y-auto scrollbar-none" : "line-clamp-2")}>{post.body}</p>
              </button>
            )}
            {post.tags.length > 0 && <p className="mt-1.5 flex flex-wrap gap-x-2 text-caption font-semibold text-white">{post.tags.slice(0, 6).map((t) => <span key={t}>#{t}</span>)}</p>}
            {post.team && (
              <div className="mt-3 space-y-2.5 rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-md">
                <TeamFacts post={post} dark />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-micro text-white/75">{post.counts.accepted} in · {post.counts.applications} applied</span>
                  <TeamAction ctl={ctl} dark />
                </div>
              </div>
            )}
          </div>

          {/* Phone action rail */}
          <div className="absolute right-2 bottom-[calc(env(safe-area-inset-bottom)+92px)] z-20 flex flex-col items-center gap-3 lg:hidden">{rail(true)}</div>
        </div>
        {/* Desktop action rail */}
        <div className="absolute bottom-6 left-full z-20 ml-5 hidden flex-col items-center gap-3 lg:flex">{rail(false)}</div>
      </div>
      <CommentsSheet post={post} open={comments} onClose={() => setComments(false)} onCount={(d) => setPost((p) => ({ ...p, counts: { ...p.counts, comments: Math.max(0, p.counts.comments + d) } }))} />
      <ShareDialog post={share ? post : null} onClose={() => setShare(false)} onShared={(n) => setPost((p) => ({ ...p, counts: { ...p.counts, shares: n } }))} />
    </section>
  );
}

function RailButton({ label, onClick, count, active, activeClass, dark, children }: { label: string; onClick: () => void; count?: number; active?: boolean; activeClass?: string; dark: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={active} className="flex flex-col items-center gap-1">
      <span
        className={cn(
          "flex size-12 items-center justify-center rounded-full transition active:scale-90",
          dark ? "text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)]" : "bg-surface-2 text-fg hover:bg-surface-3",
          active && activeClass,
        )}
      >
        {children}
      </span>
      <span className={cn("text-micro font-semibold", dark ? "text-white drop-shadow" : "text-fg-2")}>{count ? compact(count) : label}</span>
    </button>
  );
}
