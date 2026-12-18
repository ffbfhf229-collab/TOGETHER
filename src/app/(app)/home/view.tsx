"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { Bell, Camera, ChevronRight, CircleHelp, Clapperboard, Flame, Globe2, Hash, ImageIcon, MapPin, Megaphone, PenLine, RefreshCw, SlidersHorizontal, Sparkles, Trophy, UserRoundSearch, Users } from "lucide-react";
import { PostCard } from "@/components/post/post-card";
import { trackView } from "@/components/post/views";
import { Logo } from "@/components/brand";
import { Count } from "@/components/nav";
import { useBadges, useUser } from "@/components/providers";
import { Avatar, Button, ButtonLink, Empty, Skeleton, Spinner } from "@/components/ui/core";
import { DownloadAppLink, InstallNudge } from "@/components/install";
import { HeaderSearchButton } from "@/components/search";
import { DiscoverInline, DiscoverRail } from "@/components/discover";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/client";
import { FEED_KINDS, type FeedKind } from "@/lib/constants";
import type { Post } from "@/lib/types";
import { FeedTabs, type ListTab } from "./tabs";
import { AdminShortcut } from "@/components/shell";
import { SponsoredCard, adAfter, useAds } from "@/components/ads";

type FeedPage = { items: Post[]; nextOffset: number | null; before: string; city?: string | null };
type Tab = ListTab;

export function FeedView({ tab, kind }: { tab: Tab; kind: FeedKind }) {
  const { badges } = useBadges();
  const me = useUser();
  return (
    <div className="mx-auto flex w-full max-w-2xl gap-10 px-4 sm:px-6 lg:pt-7 xl:max-w-[1080px]">
      <div className="w-full max-w-2xl min-w-0 flex-1 pb-10">
        <div className="-mr-2 flex h-14 items-center lg:hidden">
          <Link href="/home" aria-label="TOGETHER, go to Home" className="rounded-lg"><Logo size="sm" /></Link>
          <span className="flex-1" />
          <DownloadAppLink compact className="hidden sm:inline-flex" />
          <HeaderSearchButton />
          <AdminShortcut />
          <Link href="/notifications" aria-label={badges.notifications ? `Notifications, ${badges.notifications} new` : "Notifications"} className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-fg-2 transition-colors hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] hover:text-fg">
            <Bell className="size-5" />
            <Count n={badges.notifications} className="absolute top-1 right-0.5" />
          </Link>
        </div>
        <div className="feed-welcome reveal pt-2 pb-4">
          <p className="eyebrow mb-1.5"><span className="size-1.5 rounded-full bg-accent shadow-[0_0_10px_var(--accent-fill)]" />Your feed</p>
          <h1 className="text-gradient pb-1 text-title-1 font-extrabold">Hi {me.displayName || me.nickname}</h1>
        </div>
        <div className="glass sticky top-[var(--top)] z-20 -mx-4 mb-4 border-b border-line px-4 sm:mx-0 sm:px-0">
          <FeedTabs tab={tab} />
        </div>
        <InstallNudge className="mb-4 sm:hidden" />
        <Composer />
        <KindFilter tab={tab} kind={kind} />
        <PostList key={`${tab}:${kind}`} tab={tab} kind={kind} />
      </div>
      <aside className="hidden w-[300px] shrink-0 xl:block" aria-label="Discover">
        <div className="sticky top-[calc(var(--top)+28px)] max-h-[calc(100dvh-var(--top)-40px)] overflow-y-auto pb-6 scrollbar-none">
          <DiscoverRail />
        </div>
      </aside>
    </div>
  );
}

/** Quick start for a new post: opens the editor with the chosen type. */
type Quota = { plan: string; used: number; limit: number | null; remaining: number | null; nextSlotAt: string | null };

function Composer() {
  const me = useUser();
  const { data: quota } = useSWR<Quota>("/api/posts/quota");
  const quick = [
    { href: "/create?type=photo", label: "Photo", icon: <Camera /> },
    { href: "/create?type=video", label: "Video", icon: <Clapperboard /> },
    { href: "/create?type=teammates", label: "Team search", icon: <Users /> },
    { href: "/create?type=event_participants", label: "Activity", icon: <Sparkles /> },
    { href: "/create?type=question", label: "Ask", icon: <CircleHelp /> },
  ];
  return (
    <section aria-label="New post" className="frame frame-hero reveal mb-5 p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <Avatar src={me.avatarUrl} name={me.nickname} size={40} userId={me.id} />
        <Link href="/create?type=text" className="group flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-[var(--field-fill)] px-4 text-body text-fg-3 shadow-[inset_0_0_0_1px_var(--line)] transition-[background-color,color,box-shadow] duration-200 hover:text-fg-2 hover:shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_45%,transparent),0_0_22px_-8px_var(--accent-fill)]">
          <PenLine className="size-4 shrink-0" /> <span className="truncate">What are you up to?</span>
        </Link>
      </div>
      <div className="scrollbar-none -mx-1 mt-2.5 flex gap-0.5 overflow-x-auto px-1">
        {quick.map((q) => (
          <Link key={q.href} href={q.href} className="press flex h-9 shrink-0 items-center gap-2 rounded-full px-3 text-caption font-semibold text-fg-2 transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] hover:text-fg pointer-coarse:h-10 [&_svg]:size-[18px] [&_svg]:text-accent">
            {q.icon}
            {q.label}
          </Link>
        ))}
      </div>
      {quota && quota.limit !== null && (
        <div className="mt-3 flex items-center gap-3 text-caption">
          <div className="flex gap-1" aria-hidden>
            {Array.from({ length: quota.limit }, (_, i) => (
              <span key={i} className={cn("h-1.5 w-5 rounded-full transition-colors", i < (quota.remaining ?? 0) ? "bg-accent-grad shadow-[0_0_8px_var(--accent-fill)]" : "bg-[color-mix(in_srgb,var(--fg)_12%,transparent)]")} />
            ))}
          </div>
          <span className="min-w-0 flex-1 text-fg-2">
            {quota.remaining
              ? <><strong className="font-semibold text-fg">{quota.remaining} of {quota.limit}</strong> posts left this week</>
              : <>Weekly posts used{quota.nextSlotAt ? ` · next one ${new Date(quota.nextSlotAt).toLocaleDateString("en-GB", { weekday: "long" })}` : ""}</>}
          </span>
          <Link href="/premium" className="tap shrink-0 rounded-[6px] font-semibold text-accent hover:underline">Post more</Link>
        </div>
      )}
    </section>
  );
}

const KIND_ICONS: Partial<Record<FeedKind, ReactNode>> = {
  photo: <ImageIcon />,
  team: <Trophy />,
  question: <CircleHelp />,
  announcement: <Megaphone />,
};

/** What kind of content to show. Kept in the URL so it survives a reload and can be shared. */
function KindFilter({ tab, kind }: { tab: Tab; kind: FeedKind }) {
  const kinds = FEED_KINDS.filter((k) => k.v !== "video");
  const hrefFor = (v: FeedKind) => {
    const p = new URLSearchParams();
    if (tab !== "foryou") p.set("tab", tab);
    if (v !== "all") p.set("kind", v);
    const q = p.toString();
    return q ? `/home?${q}` : "/home";
  };
  return (
    <nav aria-label="Show in feed" className="fade-x scrollbar-none -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0 sm:[mask-image:none]">
      {kinds.map((k) => {
        const on = k.v === kind;
        return (
          <Link
            key={k.v}
            href={hrefFor(k.v)}
            scroll={false}
            aria-current={on ? "true" : undefined}
            className={cn(
              "press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-caption font-semibold transition-colors duration-150 pointer-coarse:h-9 [&_svg]:size-3.5",
              on ? "bg-accent-soft text-fg shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_55%,transparent)]" : "bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] text-fg-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-fg",
            )}
          >
            {KIND_ICONS[k.v]}
            {k.label}
          </Link>
        );
      })}
      {kind === "question" && (
        <Link href="/questions" className="press inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-caption font-semibold text-accent pointer-coarse:h-9">
          All questions <ChevronRight className="size-3.5" />
        </Link>
      )}
      <Link href="/settings?tab=feed" aria-label="Tune your feed" title="Tune your feed" className="press ml-auto inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg-2 hover:text-fg pointer-coarse:size-9 [&_svg]:size-4">
        <SlidersHorizontal />
      </Link>
    </nav>
  );
}

function PostSkeleton({ media }: { media?: boolean }) {
  return (
    <div className="frame p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <Skeleton className="size-10 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <Skeleton className="mt-4 h-3.5 w-full" />
      <Skeleton className="mt-2 h-3.5 w-4/5" />
      {media && <Skeleton className="mt-4 aspect-[16/10] w-full rounded-[14px]" />}
      <div className="mt-4 flex gap-2 border-t border-line pt-3">
        <Skeleton className="h-6 w-14" />
        <Skeleton className="h-6 w-14" />
        <Skeleton className="h-6 w-14" />
      </div>
    </div>
  );
}

const EMPTY_BY_KIND: Record<Exclude<FeedKind, "all" | "video">, { icon: ReactNode; title: string; text: string; cta?: { href: string; label: string } }> = {
  photo: { icon: <ImageIcon />, title: "No photos here yet", text: "Photo posts from people around your interests show up here.", cta: { href: "/create?type=photo", label: "Share a photo" } },
  team: { icon: <Trophy />, title: "No open team searches", text: "When someone needs players or a group for an activity, it shows up here.", cta: { href: "/create?type=teammates", label: "Look for teammates" } },
  question: { icon: <CircleHelp />, title: "No questions yet", text: "Ask something and people with the same interests can answer.", cta: { href: "/create?type=question", label: "Ask a question" } },
  announcement: { icon: <Megaphone />, title: "No announcements", text: "Clubs and communities you join post their news here.", cta: { href: "/communities", label: "Explore communities" } },
};

function PostList({ tab, kind }: { tab: Tab; kind: FeedKind }) {
  const ads = useAds("feed");
  const q = `tab=${tab}${kind !== "all" ? `&kind=${kind}` : ""}`;
  const getKey = (i: number, prev: FeedPage | null) => {
    if (prev && prev.nextOffset === null) return null;
    if (i === 0) return `/api/feed?${q}`;
    return `/api/feed?${q}&offset=${prev!.nextOffset}&before=${encodeURIComponent(prev!.before)}`;
  };
  const { data, error, size, setSize, isLoading, isValidating, mutate } = useSWRInfinite<FeedPage>(getKey, {
    revalidateFirstPage: false,
    revalidateOnFocus: false,
    revalidateIfStale: false,
  });
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const posts = useMemo(() => {
    const seen = new Set<string>();
    const out: Post[] = [];
    for (const p of data?.flatMap((d) => d.items) ?? []) {
      if (seen.has(p.id) || gone.has(p.id)) continue;
      seen.add(p.id);
      out.push(p);
    }
    return out;
  }, [data, gone]);
  const hasMore = !!data && data[data.length - 1]?.nextOffset !== null;
  const city = data?.[0]?.city;
  const tabHref = tab === "foryou" ? "/home" : `/home?tab=${tab}`;
  const loadingMore = isValidating && size > (data?.length ?? 0);

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((e) => {
      if (e[0]?.isIntersecting) void setSize((s) => s + 1);
    }, { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, setSize, posts.length]);

  const refresh = async () => {
    setGone(new Set());
    window.scrollTo({ top: 0 });
    await mutate(undefined, { revalidate: true });
  };

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading the feed" className="space-y-4">
        <PostSkeleton media />
        <PostSkeleton />
        <PostSkeleton />
      </div>
    );
  }
  if (error && !posts.length) {
    return (
      <EmptyPanel icon={<RefreshCw />} title="The feed didn't load" text={errorMessage(error)}>
        <Button onClick={refresh}><RefreshCw className="size-4" /> Try again</Button>
      </EmptyPanel>
    );
  }
  if (!posts.length) {
    if (tab === "nearby" && city === null) {
      return (
        <EmptyPanel icon={<MapPin />} title="Add your city to see what's nearby" text="Nearby shows posts from people in your city. Your city is only shown on your profile if you choose to show it.">
          <ButtonLink href="/profile/edit">Add your city</ButtonLink>
          <ButtonLink href="/home" variant="secondary" scroll={false}>Back to For you</ButtonLink>
        </EmptyPanel>
      );
    }
    if (kind !== "all" && kind !== "video") {
      const e = EMPTY_BY_KIND[kind];
      const scope = tab === "following" ? " This tab only shows people and groups you follow." : tab === "nearby" ? ` This tab only shows posts from ${city ?? "your city"}.` : tab === "trending" ? " This tab only shows posts people engaged with this week." : "";
      return (
        <EmptyPanel icon={e.icon} title={e.title} text={e.text + scope}>
          {e.cta && <ButtonLink href={e.cta.href}>{e.cta.label}</ButtonLink>}
          <ButtonLink href={tabHref} variant="secondary" scroll={false}>Show everything</ButtonLink>
        </EmptyPanel>
      );
    }
    if (tab === "nearby") {
      return (
        <EmptyPanel icon={<MapPin />} title={`Nothing from ${city ?? "your city"} yet`} text="When people in your city post, it shows up here. Start something: a team search or an activity brings people nearby together.">
          <ButtonLink href="/create?type=event_participants">Plan an activity</ButtonLink>
          <ButtonLink href="/events" variant="secondary">Find events</ButtonLink>
        </EmptyPanel>
      );
    }
    if (tab === "trending") {
      return (
        <EmptyPanel icon={<Flame />} title="Nothing is trending yet" text="Posts that people like, comment on, save and share this week rise here.">
          <ButtonLink href="/home">See For you</ButtonLink>
          <ButtonLink href="/create" variant="secondary">Create a post</ButtonLink>
        </EmptyPanel>
      );
    }
    return tab === "following" ? (
      <EmptyPanel icon={<UserRoundSearch />} title="Nothing from your people yet" text="Posts from friends, people you follow, your clubs and communities show up here.">
        <ButtonLink href="/friends">Find friends</ButtonLink>
        <ButtonLink href="/clubs" variant="secondary">Explore clubs</ButtonLink>
      </EmptyPanel>
    ) : (
      <EmptyPanel icon={<Globe2 />} title="Your feed is empty for now" text="Be the first to post something, or find people who share your interests.">
        <ButtonLink href="/create">Create a post</ButtonLink>
        <ButtonLink href="/friends" variant="secondary">Find friends</ButtonLink>
      </EmptyPanel>
    );
  }
  return (
    <div>
      <div className="post-stack">
      {posts.map((p, i) => (
        <Fragment key={p.id}>
          <Seen id={p.id} index={i % 8}>
            <PostCard post={p} onGone={(id) => setGone((g) => new Set(g).add(id))} />
          </Seen>
          {(() => {
            const ad = adAfter(i, ads);
            return ad ? <SponsoredCard ad={ad} placement="feed" /> : null;
          })()}
          {tab === "foryou" && kind === "all" && i === Math.min(2, posts.length - 1) && <div className="xl:hidden"><DiscoverInline /></div>}
        </Fragment>
      ))}
      </div>
      <div ref={sentinel} />
      {hasMore || loadingMore ? (
        <div className="flex justify-center py-6"><Spinner className="size-6 text-fg-3" /></div>
      ) : (
        <div className="flex flex-col items-center py-10 text-center">
          <p className="text-callout font-semibold">You&apos;re all caught up</p>
          <p className="mt-1 text-caption text-fg-3">Check back later, or watch videos from the community.</p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="secondary" size="sm" onClick={refresh}><RefreshCw className="size-4" /> Refresh</Button>
            <ButtonLink href="/home/videos" size="sm" variant="soft"><Clapperboard className="size-4" /> Videos</ButtonLink>
            {kind === "all" && <ButtonLink href="/communities" size="sm" variant="ghost"><Hash className="size-4" /> Communities</ButtonLink>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Reports a post as seen once at least half of it was on screen for a second. */
function Seen({ id, index, children }: { id: string; index: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const io = new IntersectionObserver((e) => {
      if (e[0]?.isIntersecting) t = setTimeout(() => trackView(id), 1000);
      else if (t) clearTimeout(t);
    }, { threshold: 0.5 });
    io.observe(el);
    return () => {
      io.disconnect();
      if (t) clearTimeout(t);
    };
  }, [id]);
  return <div ref={ref} className="reveal" style={{ ["--i" as string]: index }}>{children}</div>;
}

function EmptyPanel({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return <Empty icon={icon} title={title} text={text} action={children} />;
}
