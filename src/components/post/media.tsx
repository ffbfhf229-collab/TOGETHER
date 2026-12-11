"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/cn";
import type { MediaItem } from "@/lib/types";

function Carousel({ items, immersive, onDoubleTap }: { items: MediaItem[]; immersive?: boolean; onDoubleTap?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const go = (d: number) => {
    const el = ref.current;
    if (el) el.scrollTo({ left: (i + d) * el.clientWidth, behavior: "smooth" });
  };
  const first = items[0];
  const ratio = first?.width && first?.height ? first.width / first.height : 4 / 5;
  return (
    <div className={cn("group relative overflow-hidden", immersive ? "size-full" : "rounded-[14px] bg-surface-2")} style={immersive ? undefined : { aspectRatio: String(Math.min(1.91, Math.max(0.8, ratio))) }}>
      <div
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          setI(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        onDoubleClick={onDoubleTap}
        className="flex size-full snap-x snap-mandatory overflow-x-auto scrollbar-none"
      >
        {items.map((m) => (
          <div key={m.id} className="relative size-full shrink-0 snap-center">
            {immersive && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.url} alt="" aria-hidden className="absolute inset-0 size-full scale-110 object-cover opacity-50 blur-2xl" />
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.url} alt="" draggable={false} className={cn("relative size-full", immersive ? "object-contain" : "object-cover")} loading="lazy" decoding="async" />
          </div>
        ))}
      </div>
      {items.length > 1 && (
        <>
          <div className={cn("pointer-events-none absolute inset-x-0 flex justify-center gap-1.5", immersive ? "top-20" : "bottom-3")}>
            {items.map((m, k) => (
              <span key={m.id} className={cn("h-1.5 rounded-full transition-all", k === i ? "w-5 bg-white" : "w-1.5 bg-white/55")} />
            ))}
          </div>
          {i > 0 && (
            <button type="button" aria-label="Previous photo" onClick={() => go(-1)} className="absolute top-1/2 left-3 hidden size-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition group-hover:opacity-100 sm:flex">
              <ChevronLeft className="size-5" />
            </button>
          )}
          {i < items.length - 1 && (
            <button type="button" aria-label="Next photo" onClick={() => go(1)} className="absolute top-1/2 right-3 hidden size-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition group-hover:opacity-100 sm:flex">
              <ChevronRight className="size-5" />
            </button>
          )}
        </>
      )}
    </div>
  );
}

function ImmersiveVideo({ item, active, muted, onToggleMute, onDoubleTap }: { item: MediaItem; active: boolean; muted: boolean; onToggleMute: () => void; onDoubleTap?: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (active) {
      v.play().catch(() => null);
    } else {
      v.pause();
      v.currentTime = 0;
    }
  }, [active]);
  const portrait = item.width && item.height ? item.height > item.width : true;
  return (
    <div className="relative size-full bg-black" onDoubleClick={onDoubleTap}>
      <video
        ref={ref}
        src={item.url}
        muted={muted}
        loop
        playsInline
        preload={active ? "auto" : "metadata"}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onClick={() => {
          const v = ref.current;
          if (!v) return;
          if (v.paused) v.play().catch(() => null);
          else v.pause();
        }}
        className={cn("size-full", portrait ? "object-cover" : "object-contain")}
      />
      {paused && active && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur"><Play className="size-8 translate-x-0.5" fill="currentColor" /></span>
        </span>
      )}
      <button type="button" onClick={onToggleMute} aria-label={muted ? "Unmute" : "Mute"} className="absolute top-20 right-3 flex size-10 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur">
        {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
      </button>
      {!paused && active && <Pause className="hidden" />}
    </div>
  );
}

/** Photos and video of a post. */
export function PostMedia({ media, immersive, active = false, muted = true, onToggleMute, onDoubleTap }: { media: MediaItem[]; immersive?: boolean; active?: boolean; muted?: boolean; onToggleMute?: () => void; onDoubleTap?: () => void }) {
  if (!media.length) return null;
  const video = media.find((m) => m.kind === "video");
  if (video) {
    if (immersive) return <ImmersiveVideo item={video} active={active} muted={muted} onToggleMute={onToggleMute ?? (() => null)} onDoubleTap={onDoubleTap} />;
    return <video src={video.url} controls playsInline preload="metadata" className="max-h-[620px] w-full rounded-[14px] bg-black" />;
  }
  const images = media.filter((m) => m.kind === "image");
  return <Carousel items={images} immersive={immersive} onDoubleTap={onDoubleTap} />;
}
