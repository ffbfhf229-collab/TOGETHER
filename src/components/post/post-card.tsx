"use client";

import { useState } from "react";
import Link from "next/link";
import { Bookmark, CheckCircle2, CircleHelp, Hash, Heart, MapPin, MessageCircle, Megaphone, Send, ShieldCheck, Lock, Sparkles, Users } from "lucide-react";
import { Avatar, Badge, InterestPill, PlanBadge, StaffBadge, buttonStyles } from "../ui/core";
import { MemberName } from "../cosmetics/avatar";
import { ShareDialog } from "../share";
import { cn } from "@/lib/cn";
import { compact, timeAgo } from "@/lib/format";
import { POST_TYPES, QUESTION_CATEGORIES, TEAM_POST_TYPES } from "@/lib/constants";
import type { Post, RecommendationReason } from "@/lib/types";
import { usePost, type PostCtl } from "./use-post";
import { PostMedia } from "./media";
import { TeamAction, TeamFacts } from "./team";
import { CommentsSheet } from "./comments";
import { PostMenu } from "./post-menu";

export function PostCard({ post, onGone, className }: { post: Post; onGone?: (id: string) => void; className?: string }) {
  const ctl = usePost(post, onGone);
  return <PostCardView ctl={ctl} className={className} />;
}

export function PostBadges({ post, dark }: { post: Post; dark?: boolean }) {
  const team = TEAM_POST_TYPES.includes(post.type);
  const chip = cn("inline-flex h-6 items-center gap-1 rounded-full px-2 text-micro font-semibold [&_svg]:size-3", dark ? "bg-white/15 text-white backdrop-blur" : "bg-surface-2 text-fg-2");
  return (
    <>
      {post.promoted && <span className={cn(chip, dark ? "bg-accent/80" : "bg-accent-soft text-accent")}>Promoted</span>}
      {team && <span className={cn(chip, dark ? "bg-success/80" : "bg-success-soft text-success")}><Users />{POST_TYPES[post.type].label}</span>}
      {(post.type === "club_announcement" || post.type === "community_announcement") && <span className={chip}><Megaphone />Announcement</span>}
      {post.type === "question" && <span className={cn(chip, dark ? "bg-accent/70" : "bg-accent-soft text-accent")}><CircleHelp />{QUESTION_CATEGORIES[post.question?.category ?? "other"]}</span>}
      {post.status === "closed" && <span className={chip}><Lock />Closed</span>}
    </>
  );
}

export function PostCardView({ ctl, className, detail }: { ctl: PostCtl; className?: string; detail?: boolean }) {
  const { post, setPost } = ctl;
  const [comments, setComments] = useState(false);
  const [share, setShare] = useState(false);
  const [expanded, setExpanded] = useState(!!detail);
  const hasMedia = post.media.length > 0;
  const question = post.type === "question";
  const announcement = (post.type === "club_announcement" || post.type === "community_announcement") && !!(post.club || post.community);
  const team = !!post.team;
  const long = post.body.length > (hasMedia ? 200 : 280);
  const textOnly = post.type === "text" && !hasMedia && !post.title && post.body.length < 160;
  const chips = post.promoted || post.status === "closed" || post.category || (!announcement && (post.club || post.community));

  const body = post.body && (
    <div className={cn(question ? "mt-2" : "mt-2.5")}>
      <p
        className={cn(
          "break-words whitespace-pre-wrap",
          question && !post.title ? "text-title-3 leading-snug font-medium" : textOnly ? "text-[19px] leading-[1.45] font-medium tracking-[-0.01em]" : "text-body leading-relaxed",
          !expanded && long && (hasMedia ? "line-clamp-3" : "line-clamp-5"),
        )}
      >
        {post.body}
      </p>
      {long && !expanded && <button type="button" onClick={() => setExpanded(true)} className="mt-1 rounded-[6px] text-callout font-semibold text-accent">Show more</button>}
    </div>
  );

  return (
    <article className={cn("feed-card relative px-4 py-5 sm:px-5", className)}>
      {announcement ? (
        <AnnouncementStrip post={post} />
      ) : (
        post.recommendation && !detail && <WhyThis reason={post.recommendation} />
      )}
      <header className="flex items-start gap-3">
        <Link href={`/u/${post.author.nickname}`} className="shrink-0 rounded-full"><Avatar src={post.author.avatarUrl} name={post.author.nickname} size={42} userId={post.author.id} /></Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link href={`/u/${post.author.nickname}`} className="tap truncate rounded-[4px] text-body font-semibold hover:underline"><MemberName userId={post.author.id}>{post.author.nickname}</MemberName></Link>
            <PlanBadge plan={post.author.plan} />
            <StaffBadge role={post.author.role} />
          </div>
          <p className="flex flex-wrap items-center gap-x-1.5 text-caption text-fg-3">
            <Link href={`/post/${post.id}`} className="tap rounded-[4px] hover:underline">{timeAgo(post.createdAt)}</Link>
            {post.city && <><span aria-hidden>·</span><span className="inline-flex items-center gap-0.5"><MapPin className="size-3" />{post.city}</span></>}
            {post.visibility !== "everyone" && <><span aria-hidden>·</span><span>{post.visibility === "friends" ? "Friends" : "Only me"}</span></>}
          </p>
        </div>
        <PostMenu ctl={ctl} onDetail={detail} />
      </header>

      {chips && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {post.promoted && <Badge tone="accent">Promoted</Badge>}
          {post.status === "closed" && <Badge><Lock className="size-3" />Closed</Badge>}
          {!announcement && post.club && <Link href={`/clubs/${post.club.slug}`} className="rounded-full"><Badge tone="success"><ShieldCheck className="size-3" />{post.club.name}</Badge></Link>}
          {!announcement && post.community && <Link href={`/communities/${post.community.slug}`} className="rounded-full"><Badge><Hash className="size-3" />{post.community.name}</Badge></Link>}
          {post.category && <InterestPill interest={post.category} size="sm" />}
        </div>
      )}

      {question ? (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-caption font-semibold text-accent">
            <CircleHelp className="size-4" /> Question · {QUESTION_CATEGORIES[post.question?.category ?? "other"]}
            {post.question?.acceptedCommentId && <span className="ml-1.5 inline-flex items-center gap-1 text-success"><CheckCircle2 className="size-4" /> Solved</span>}
          </p>
          {post.title && <h3 className="mt-1.5 text-title-2 font-bold">{post.title}</h3>}
          {body}
          {!detail && (
            <button type="button" onClick={() => setComments(true)} className={cn(buttonStyles({ variant: "secondary", size: "sm" }), "mt-4")}>
              <MessageCircle />
              {post.counts.comments ? `${compact(post.counts.comments)} ${post.counts.comments === 1 ? "answer" : "answers"} · Add yours` : "Be the first to answer"}
            </button>
          )}
        </div>
      ) : (
        <>
          {post.title && <h3 className={cn("mt-3 leading-snug font-semibold", team ? "text-title-2 font-bold" : "text-title-3")}>{post.title}</h3>}
          {body}
        </>
      )}
      {post.tags.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-x-2 text-callout font-medium text-accent">{post.tags.map((t) => <span key={t}>#{t}</span>)}</p>
      )}
      {hasMedia && <div className="mt-3"><PostMedia media={post.media} onDoubleTap={() => !post.viewer.liked && ctl.toggleLike()} /></div>}
      {team && <TeamPanel ctl={ctl} />}

      <footer className="mt-3 -mr-2.5 -mb-2 -ml-2.5 flex items-center gap-1">
        <ActionButton label="Like" active={post.viewer.liked} onClick={ctl.toggleLike} count={post.counts.likes} activeClass="text-danger">
          <LikeIcon liked={post.viewer.liked} />
        </ActionButton>
        <ActionButton label={post.type === "question" ? "Answer" : "Comment"} onClick={() => setComments(true)} count={post.counts.comments} hidden={detail}>
          <MessageCircle className="size-5" />
        </ActionButton>
        <ActionButton label="Share" onClick={() => setShare(true)} count={post.counts.shares}>
          <Send className="size-5" />
        </ActionButton>
        <span className="flex-1" />
        <ActionButton label={post.viewer.saved ? "Saved" : "Save"} active={post.viewer.saved} onClick={ctl.toggleSave} activeClass="text-accent">
          <Bookmark className="size-5" fill={post.viewer.saved ? "currentColor" : "none"} />
        </ActionButton>
      </footer>
      {!detail && <CommentsSheet post={post} open={comments} onClose={() => setComments(false)} onCount={(d) => setPost((p) => ({ ...p, counts: { ...p.counts, comments: Math.max(0, p.counts.comments + d) } }))} />}
      <ShareDialog post={share ? post : null} onClose={() => setShare(false)} onShared={(n) => setPost((p) => ({ ...p, counts: { ...p.counts, shares: n } }))} />
    </article>
  );
}

const REASONS: Record<RecommendationReason["kind"], string> = {
  promoted: "Promoted",
  friend: "From a friend",
  club: "From your club",
  community: "From your community",
  following: "From someone you follow",
  similar: "Because you asked for more like this",
  interest: "Matches your interests",
  creator: "You often like this creator",
  nearby: "From your city",
  popular: "Popular on TOGETHER",
  language: "In a language you speak",
  discover: "Something new for you",
};

/** Why the feed picked this post (computed from real signals by the ranking service). */
function WhyThis({ reason }: { reason: RecommendationReason }) {
  if (reason.kind === "promoted") return null; // shown as a badge already
  const text = reason.kind === "interest" && reason.detail ? `Because you like ${reason.detail}` : REASONS[reason.kind];
  return <p className="mb-3 flex items-center gap-1.5 text-micro font-medium text-fg-3"><Sparkles className="size-3.5 text-accent" />{text}</p>;
}

/** Club and community announcements lead with who is speaking. */
function AnnouncementStrip({ post }: { post: Post }) {
  const club = post.club;
  const href = club ? `/clubs/${club.slug}` : `/communities/${post.community!.slug}`;
  const name = club ? club.name : post.community!.name;
  return (
    <Link href={href} className="mb-3 flex items-center gap-2 text-caption text-fg-3 transition-colors hover:text-fg">
      <Megaphone className="size-4 shrink-0 text-accent" />
      <span className="min-w-0 truncate"><span className="font-semibold text-fg">{name}</span> announced</span>
      {club && <ShieldCheck className="size-4 shrink-0 text-success" aria-label="Verified club" />}
    </Link>
  );
}

/** Team searches read like a ticket: what, when, how many spots are left, and one action. */
function TeamPanel({ ctl }: { ctl: PostCtl }) {
  const { post } = ctl;
  const spots = post.team?.spots ?? null;
  const filled = Math.min(post.counts.accepted, spots ?? post.counts.accepted);
  return (
    <div className="mt-3 rounded-field bg-[color-mix(in_srgb,var(--fg)_4%,transparent)] p-4">
      <p className="mb-3 flex items-center gap-2 text-caption font-semibold">
        <Users className="size-4 text-success" />
        {POST_TYPES[post.type].label}
        {post.status === "closed" && <span className="ml-auto font-medium text-fg-3">Closed</span>}
      </p>
      <div className="space-y-3">
        <TeamFacts post={post} />
        {spots !== null && spots > 0 && (
          <div>
            <div className="flex gap-1" aria-hidden>
              {Array.from({ length: Math.min(spots, 12) }, (_, i) => (
                <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < Math.round((filled / spots) * Math.min(spots, 12)) ? "bg-success" : "bg-surface-3")} />
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-caption text-fg-2"><span className="tabular font-semibold text-fg">{post.counts.accepted}</span> accepted · <span className="tabular">{post.counts.applications}</span> applied</span>
          <TeamAction ctl={ctl} />
        </div>
      </div>
    </div>
  );
}

/** A quiet outline-to-solid state; motion comes from the shared icon system. */
export function LikeIcon({ liked, className = "size-5" }: { liked: boolean; className?: string }) {
  return (
    <span className="relative inline-flex" data-icon-active={liked || undefined}>
      <Heart className={className} fill={liked ? "currentColor" : "none"} />
    </span>
  );
}

function ActionButton({ label, onClick, count, active, activeClass, hidden, children }: { label: string; onClick: () => void; count?: number; active?: boolean; activeClass?: string; hidden?: boolean; children: React.ReactNode }) {
  if (hidden) return null;
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={active} className={cn("flex h-9 items-center gap-1.5 rounded-full px-2.5 text-callout font-medium text-fg-2 transition-[background-color,color,transform] duration-150 hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] hover:text-fg active:scale-95 pointer-coarse:h-11 [&_svg]:size-[19px]", active && activeClass)}>
      {children}
      {count !== undefined && count > 0 && <span>{compact(count)}</span>}
    </button>
  );
}
