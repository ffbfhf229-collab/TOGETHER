"use client";

import { useEffect, useRef } from "react";
import useSWR from "swr";
import { ExternalLink } from "lucide-react";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";

/**
 * First-party ads for FREE members. The server returns no ads for ad-free
 * plans, disabled placements or when no campaign runs, so these components
 * render nothing in those cases. Use them only in public browsing lists
 * (feed, videos, Find Friends, search): never in chats, sign-in, security or
 * account screens.
 */
export type AdPlacement = "feed" | "videos" | "friends" | "search";
export type Ad = { id: string; advertiser: string; headline: string; body: string; imageUrl: string | null; targetUrl: string; cta: string; isTest: boolean };
type AdsResponse = { ads: Ad[]; spacing: number | null };

const EMPTY: AdsResponse = { ads: [], spacing: null };

export function useAds(placement: AdPlacement, count = 2): AdsResponse {
  const { data } = useSWR<AdsResponse>(`/api/ads?placement=${placement}&count=${count}`, {
    revalidateOnFocus: false,
    revalidateIfStale: false,
    dedupingInterval: 10 * 60_000,
    shouldRetryOnError: false,
  });
  return data ?? EMPTY;
}

/** The ad to show after list item `index` (0-based): one after every `spacing` items, while ads last. */
export function adAfter(index: number, { ads, spacing }: AdsResponse): Ad | null {
  if (!spacing || ads.length === 0 || (index + 1) % spacing !== 0) return null;
  return ads[(index + 1) / spacing - 1] ?? null;
}

function track(ad: Ad, placement: AdPlacement, kind: "impression" | "click") {
  if (kind === "click") {
    // keepalive: the tap opens a new tab, and the count must not be lost.
    void fetch("/api/ads/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId: ad.id, placement, kind }),
      credentials: "same-origin",
      keepalive: true,
    }).catch(() => {});
    return;
  }
  void api("/api/ads/track", { body: { campaignId: ad.id, placement, kind } }).catch(() => {});
}

/** A clearly labelled ad. An impression counts once, after half of it was visible for one second. */
export function SponsoredCard({ ad, placement, className }: { ad: Ad; placement: AdPlacement; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (done) return;
        if (entry?.isIntersecting) {
          timer = setTimeout(() => {
            done = true;
            track(ad, placement, "impression");
            io.disconnect();
          }, 1000);
        } else if (timer) {
          clearTimeout(timer);
        }
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      io.disconnect();
    };
  }, [ad, placement]);

  const label = ad.isTest ? "Test ad" : "Sponsored";
  return (
    <article ref={ref} aria-label={`${label}: ${ad.advertiser}`} data-ad={ad.id} className={cn("feed-card relative px-4 py-5 sm:px-5", className)}>
      <p className="text-caption font-semibold tracking-wide text-fg-3 uppercase">
        {label} <span className="font-normal tracking-normal normal-case">· {ad.advertiser}</span>
      </p>
      <div className="mt-3 flex gap-4">
        {ad.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- self-hosted ad image, any size
          <img src={ad.imageUrl} alt="" loading="lazy" className="size-20 shrink-0 rounded-xl object-cover sm:size-24" />
        )}
        <div className="min-w-0">
          <h3 className="text-title-3 font-semibold">{ad.headline}</h3>
          {ad.body && <p className="mt-1 text-callout text-fg-2">{ad.body}</p>}
        </div>
      </div>
      <a
        href={ad.targetUrl}
        target="_blank"
        rel="sponsored noopener noreferrer"
        onClick={() => track(ad, placement, "click")}
        className="mt-4 inline-flex items-center gap-1.5 text-callout font-semibold text-accent hover:underline"
      >
        {ad.cta} <ExternalLink className="size-4" aria-hidden />
      </a>
      {ad.isTest && <p className="mt-2 text-caption text-fg-3">This is a test placement, not a real advertiser.</p>}
    </article>
  );
}
