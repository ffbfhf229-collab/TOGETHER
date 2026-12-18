"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import useSWRInfinite from "swr/infinite";
import { Bell, Clapperboard, RefreshCw } from "lucide-react";
import { FeedItem } from "@/components/post/feed-item";
import { LogoMark } from "@/components/brand";
import { useBadges } from "@/components/providers";
import { ButtonLink, Button, Spinner } from "@/components/ui/core";
import { errorMessage } from "@/lib/client";
import type { Post } from "@/lib/types";
import { FeedTabs } from "../tabs";
import { SponsoredCard, adAfter, useAds } from "@/components/ads";

type FeedPage = { items: Post[]; nextOffset: number | null; before: string };

/** Full-screen vertical video feed. */
export default function VideosPage() {
  const { badges } = useBadges();
  return (
    <div className="relative h-[var(--video)] overflow-hidden bg-black lg:bg-bg">
      <header className="pointer-events-none absolute inset-x-0 top-0 z-30">
        <div className="mx-auto flex h-16 max-w-xl items-center justify-between gap-2 px-3 pt-[env(safe-area-inset-top)] lg:max-w-[min(520px,calc((var(--video)-40px)*0.62))] lg:pt-5">
          <Link href="/home" aria-label="Feed" className="pointer-events-auto text-white lg:invisible"><LogoMark className="size-7" mono /></Link>
          <div className="pointer-events-auto"><FeedTabs tab="videos" dark /></div>
          <Link href="/notifications" aria-label="Notifications" className="pointer-events-auto relative flex size-9 items-center justify-center text-white drop-shadow lg:invisible">
            <Bell className="size-6" />
            {badges.notifications > 0 && <span className="absolute top-0.5 right-0 min-w-[18px] rounded-full bg-accent px-1 text-center text-[11px] leading-[18px] font-semibold">{badges.notifications > 99 ? "99+" : badges.notifications}</span>}
          </Link>
        </div>
      </header>
      <VideoFeed />
    </div>
  );
}

function VideoFeed() {
  const videoAds = useAds("videos");
  const getKey = (i: number, prev: FeedPage | null) => {
    if (prev && prev.nextOffset === null) return null;
    if (i === 0) return `/api/feed?tab=foryou&kind=video`;
    return `/api/feed?tab=foryou&kind=video&offset=${prev!.nextOffset}&before=${encodeURIComponent(prev!.before)}`;
  };
  const { data, error, setSize, isLoading, isValidating, mutate } = useSWRInfinite<FeedPage>(getKey, { revalidateFirstPage: false, revalidateOnFocus: false, revalidateIfStale: false, revalidateOnReconnect: false });
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);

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

  const more = useRef({ len: 0, hasMore: false, loading: false });
  useLayoutEffect(() => {
    more.current = { len: posts.length, hasMore, loading: isValidating };
  });
  const onActive = useCallback(
    (i: number) => {
      setActive(i);
      const m = more.current;
      if (m.hasMore && !m.loading && i >= m.len - 3) void setSize((s) => s + 1);
    },
    [setSize],
  );
  const onGone = useCallback((id: string) => setGone((g) => new Set(g).add(id)), []);

  // Keyboard navigation on desktop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
      const el = scroller.current;
      if (!el) return;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        el.scrollBy({ top: el.clientHeight, behavior: "smooth" });
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        el.scrollBy({ top: -el.clientHeight, behavior: "smooth" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const refresh = async () => {
    setGone(new Set());
    scroller.current?.scrollTo({ top: 0 });
    await mutate(undefined, { revalidate: true });
  };

  return (
    <div ref={scroller} className="snap-feed h-full overflow-y-auto scrollbar-none">
      {isLoading ? (
        <Frame><Spinner className="size-8 text-white/70" /></Frame>
      ) : error && !posts.length ? (
        <Frame>
          <p className="max-w-xs text-center text-body text-white/80">{errorMessage(error)}</p>
          <Button variant="inverted" size="sm" className="mt-4 bg-white text-black" onClick={refresh}><RefreshCw className="size-4" /> Try again</Button>
        </Frame>
      ) : posts.length === 0 ? (
        <Frame>
          <span className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-white/10 text-white"><Clapperboard className="size-8" /></span>
          <h2 className="text-xl font-semibold text-white">No videos yet</h2>
          <p className="mt-2 max-w-xs text-center text-body text-white/70">Videos from the community appear here. Share the first one.</p>
          <div className="mt-6 flex gap-2">
            <ButtonLink href="/create?type=video" variant="inverted" className="bg-white text-black"><Clapperboard className="size-4" /> Upload a video</ButtonLink>
            <ButtonLink href="/home" variant="ghost" className="text-white hover:bg-white/10 hover:text-white">Back to posts</ButtonLink>
          </div>
        </Frame>
      ) : (
        <>
          {posts.map((p, i) => {
            const ad = adAfter(i, videoAds);
            return (
              <Fragment key={p.id}>
                <FeedItem post={p} index={i} active={i === active} onActive={onActive} onGone={onGone} muted={muted} onToggleMute={() => setMuted((m) => !m)} />
                {ad && <Frame><SponsoredCard ad={ad} placement="videos" className="w-full max-w-sm rounded-2xl" /></Frame>}
              </Fragment>
            );
          })}
          {hasMore ? (
            <Frame><Spinner className="size-7 text-white/70" /></Frame>
          ) : (
            <Frame>
              <h2 className="text-xl font-semibold text-white">You&apos;re all caught up</h2>
              <p className="mt-2 max-w-xs text-center text-body text-white/70">That&apos;s every video for now.</p>
              <div className="mt-6 flex gap-2">
                <Button variant="inverted" className="bg-white text-black" onClick={refresh}><RefreshCw className="size-4" /> Refresh</Button>
                <ButtonLink href="/create?type=video" variant="ghost" className="text-white hover:bg-white/10 hover:text-white">Upload a video</ButtonLink>
              </div>
            </Frame>
          )}
        </>
      )}
    </div>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <section className="snap-item flex h-full w-full items-center justify-center lg:py-5">
      <div className="flex h-full w-full flex-col items-center justify-center bg-neutral-950 px-6 lg:w-[min(480px,calc((var(--video)-40px)*0.62))] lg:rounded-[28px]">{children}</div>
    </section>
  );
}
