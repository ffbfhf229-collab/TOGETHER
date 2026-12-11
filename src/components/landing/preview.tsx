"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Search, House, Globe2, MessageCircle, ShieldCheck, Settings, Trophy, CalendarDays, Check, Sparkles, Mountain, Camera } from "lucide-react";
import { LogoMark } from "@/components/brand";
import { cn } from "@/lib/cn";

/**
 * The landing page's product preview: a small, honest illustration of the app
 * built from the same visual language (not a screenshot and not live data).
 * It plays three short scenes of Planet: searching → a match → the first chat.
 * Paused off-screen and in background tabs; a still frame under reduced motion.
 */
const SCENES = ["search", "match", "chat"] as const;
type Scene = (typeof SCENES)[number];

function reducedMotion() {
  const m = document.documentElement.dataset.motion;
  return m === "reduced" || (m !== "full" && matchMedia("(prefers-reduced-motion: reduce)").matches);
}

export function ProductPreview({ className }: { className?: string }) {
  const [scene, setScene] = useState<Scene>("match");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reducedMotion()) return;
    let visible = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer || !visible || document.hidden) return;
      timer = setInterval(() => setScene((s) => SCENES[(SCENES.indexOf(s) + 1) % SCENES.length]), 3800);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) start();
      else stop();
    });
    if (root.current) io.observe(root.current);
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    // Begin from the search so the story reads in order.
    const first = setTimeout(() => setScene("search"), 0);
    start();
    return () => {
      clearTimeout(first);
      stop();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <figure ref={root} className={cn("relative", className)}>
      <div className="glass-panel rounded-[26px] p-2">
        <div className="overflow-hidden rounded-[20px] border border-line bg-surface">
          {/* Window bar */}
          <div className="flex h-11 items-center gap-3 border-b border-line px-4">
            <LogoMark className="size-5" />
            <div className="mx-auto flex h-7 w-full max-w-[260px] items-center gap-2 rounded-[9px] bg-surface-2 px-2.5 text-micro text-fg-3 shadow-[inset_0_0_0_1px_var(--line)]">
              <Search className="size-3.5" /> People, clubs, events
            </div>
            <span className="size-6 rounded-full bg-[linear-gradient(160deg,hsl(212_42%_52%),hsl(240_48%_36%))]" />
          </div>
          <div className="flex">
            {/* Rail */}
            <div aria-hidden className="hidden w-12 shrink-0 flex-col items-center gap-3 border-r border-line py-4 text-fg-3 sm:flex [&_svg]:size-[18px]">
              <House /><Globe2 className="text-accent" /><MessageCircle /><ShieldCheck /><Settings />
            </div>
            {/* Stage */}
            <div className="min-w-0 flex-1 p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <p className="text-overline-label">Planet</p>
                <span className="flex gap-1">
                  {SCENES.map((s) => <span key={s} className={cn("h-1 rounded-full transition-all duration-500", s === scene ? "w-5 bg-accent" : "w-1.5 bg-line-strong")} />)}
                </span>
              </div>
              <div className="relative mt-3 h-[212px]">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={scene}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0"
                  >
                    {scene === "search" ? <SearchScene /> : scene === "match" ? <MatchScene /> : <ChatScene />}
                  </motion.div>
                </AnimatePresence>
              </div>
              {/* Below the stage: what else lives in the feed */}
              <div className="mt-4 grid gap-2.5 sm:grid-cols-[1.25fr_1fr]">
                <div className="rounded-[14px] border border-line bg-surface-2/60 p-3">
                  <div className="flex items-center gap-2 text-micro font-semibold text-fg-2">
                    <span className="flex size-6 items-center justify-center rounded-[8px] bg-accent-soft text-accent"><Trophy className="size-3.5" /></span>
                    Team search
                  </div>
                  <p className="mt-2 text-caption font-semibold text-fg">Two more for 5-a-side</p>
                  <p className="text-micro text-fg-3">Thursday 19:00 · Intermediate</p>
                </div>
                <div className="rounded-[14px] border border-line bg-surface-2/60 p-3">
                  <div className="flex items-center gap-2 text-micro font-semibold text-fg-2">
                    <span className="flex size-6 items-center justify-center rounded-[8px] bg-success-soft text-success"><CalendarDays className="size-3.5" /></span>
                    Event
                  </div>
                  <p className="mt-2 text-caption font-semibold text-fg">Sunday run club</p>
                  <p className="flex items-center gap-1 text-micro text-success"><Check className="size-3" /> You&apos;re going</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-micro text-fg-3">Illustration of the app. Names and content are examples.</figcaption>
    </figure>
  );
}

function Orb() {
  return (
    <span aria-hidden className="relative block size-20 shrink-0 sm:size-24">
      <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,color-mix(in_srgb,var(--accent-2)_80%,white)_0%,var(--accent)_38%,color-mix(in_oklab,var(--accent)_45%,var(--violet))_70%,#0b0d14_100%)] shadow-[0_0_40px_-8px_var(--accent-glow)]" />
      <span className="live-pulse absolute inset-0 rounded-full" />
      <span className="absolute inset-0 rounded-full shadow-[inset_-10px_-14px_24px_rgba(0,0,0,0.55),inset_6px_6px_14px_rgba(255,255,255,0.15)]" />
    </span>
  );
}

function SearchScene() {
  return (
    <div className="flex h-full items-center gap-5">
      <Orb />
      <div className="min-w-0">
        <p className="text-title-3 font-semibold text-fg">Looking for someone right now</p>
        <p className="mt-1 text-caption text-fg-2">Only real people searching at the same time, in your age group.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {["18+", "Anywhere", "Climbing"].map((c) => <span key={c} className="rounded-full bg-surface-2 px-2.5 py-1 text-micro font-medium text-fg-2 shadow-[inset_0_0_0_1px_var(--line)]">{c}</span>)}
        </div>
      </div>
    </div>
  );
}

function MatchScene() {
  return (
    <div className="flex h-full flex-col justify-center">
      <div className="flex items-center gap-3">
        <div className="flex -space-x-3">
          <span className="flex size-11 items-center justify-center rounded-full bg-[linear-gradient(160deg,hsl(212_42%_52%),hsl(240_48%_36%))] font-display font-semibold text-white ring-2 ring-surface">Y</span>
          <span className="flex size-11 items-center justify-center rounded-full bg-[linear-gradient(160deg,hsl(330_42%_52%),hsl(358_48%_36%))] font-display font-semibold text-white ring-2 ring-surface">M</span>
        </div>
        <div>
          <p className="flex items-center gap-1.5 text-title-3 font-semibold"><Sparkles className="size-4 text-accent" /> You matched with Mira</p>
          <p className="text-caption text-fg-2">You both love climbing and photography.</p>
        </div>
      </div>
      <div className="mt-3 flex gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-micro font-medium text-fg-2 shadow-[inset_0_0_0_1px_var(--line)]"><Mountain className="size-3 text-[#f59e0b]" /> Climbing</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-micro font-medium text-fg-2 shadow-[inset_0_0_0_1px_var(--line)]"><Camera className="size-3 text-[#38bdf8]" /> Photography</span>
      </div>
      <div className="mt-3 rounded-[12px] bg-accent-soft px-3 py-2 text-caption text-fg shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_22%,transparent)]">
        <span className="font-semibold text-accent">Starter · </span>Ask which wall they climb on.
      </div>
      <div className="mt-3 flex gap-2">
        <span className="bg-accent-gradient flex h-8 items-center rounded-[10px] px-3 text-micro font-semibold text-white">Say hi</span>
        <span className="flex h-8 items-center rounded-[10px] bg-surface-2 px-3 text-micro font-semibold text-fg-2 shadow-[inset_0_0_0_1px_var(--line)]">Not now</span>
      </div>
    </div>
  );
}

function ChatScene() {
  return (
    <div className="flex h-full flex-col justify-end gap-2 pb-1">
      <p className="mx-auto mb-1 text-micro text-fg-3">Intro chat · you both decide afterwards</p>
      <div className="max-w-[78%] self-start rounded-[16px] rounded-bl-[6px] bg-surface-2 px-3 py-2 text-caption text-fg shadow-[inset_0_0_0_1px_var(--line)]">Hey! Which wall do you usually climb on?</div>
      <div className="bg-accent-gradient max-w-[78%] self-end rounded-[16px] rounded-br-[6px] px-3 py-2 text-caption text-white">The boulder hall by the river. Saturday?</div>
      <div className="flex items-center gap-1 self-start rounded-[16px] bg-surface-2 px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]" aria-label="Mira is typing">
        {[0, 1, 2].map((i) => <span key={i} className="typing-dot size-1.5 rounded-full bg-fg-3" style={{ animationDelay: `${i * 0.18}s` }} />)}
      </div>
    </div>
  );
}
