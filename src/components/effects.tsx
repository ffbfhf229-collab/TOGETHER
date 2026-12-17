"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/cn";

// Pointer effects for the whole app from one listener. Elements opt in with an
// attribute: data-magnetic (leans towards the pointer), data-tilt (turns in 3D),
// data-spotlight (light follows the pointer), data-cursor="Preview" (a label
// travels with the pointer; the system cursor always stays visible).
// Touch screens and reduced motion never run any of it.

const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));

export function PointerEffects() {
  const label = useRef<HTMLDivElement>(null);

  // Micro-interactions: a toggle the member just pressed (like, save, follow…)
  // is marked once, so its "on" animation plays for that press and never on
  // page load for things that were already on (see .micro rules in globals.css).
  useEffect(() => {
    const mark = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>("button[aria-pressed], [role=switch], [role=radio]") : null;
      if (el) el.dataset.touched = "";
    };
    document.addEventListener("click", mark, true);
    return () => document.removeEventListener("click", mark, true);
  }, []);

  useEffect(() => {
    const fine = matchMedia("(hover: hover) and (pointer: fine)");
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const allowed = () => fine.matches && !calm.matches && document.documentElement.dataset.motion !== "reduced";
    const active: Partial<Record<"magnetic" | "tilt" | "spotlight", HTMLElement>> = {};
    let frame = 0;
    let last: PointerEvent | null = null;

    const release = (kind: keyof typeof active) => {
      const el = active[kind];
      if (!el) return;
      for (const v of { magnetic: ["--mx", "--my"], tilt: ["--rx", "--ry"], spotlight: [] }[kind]) el.style.removeProperty(v);
      delete el.dataset.lit;
      delete active[kind];
    };
    const enter = (kind: keyof typeof active, el: HTMLElement | null) => {
      if (active[kind] === el) return;
      release(kind);
      if (el) active[kind] = el;
    };

    const draw = () => {
      frame = 0;
      const e = last;
      if (!e) return;
      const target = e.target instanceof Element ? e.target : null;
      const find = (attribute: string) => target?.closest<HTMLElement>(`[${attribute}]`) ?? null;
      enter("magnetic", find("data-magnetic"));
      enter("tilt", find("data-tilt"));
      enter("spotlight", find("data-spotlight"));

      if (active.magnetic) {
        const r = active.magnetic.getBoundingClientRect();
        active.magnetic.style.setProperty("--mx", `${clamp((e.clientX - r.left - r.width / 2) * 0.22, 8).toFixed(1)}px`);
        active.magnetic.style.setProperty("--my", `${clamp((e.clientY - r.top - r.height / 2) * 0.28, 6).toFixed(1)}px`);
      }
      if (active.tilt) {
        const r = active.tilt.getBoundingClientRect();
        active.tilt.style.setProperty("--ry", `${clamp(((e.clientX - r.left) / r.width - 0.5) * 12, 6).toFixed(2)}deg`);
        active.tilt.style.setProperty("--rx", `${clamp(((e.clientY - r.top) / r.height - 0.5) * -10, 5).toFixed(2)}deg`);
      }
      if (active.spotlight) {
        const r = active.spotlight.getBoundingClientRect();
        active.spotlight.style.setProperty("--sx", `${Math.round(e.clientX - r.left)}px`);
        active.spotlight.style.setProperty("--sy", `${Math.round(e.clientY - r.top)}px`);
        active.spotlight.dataset.lit = "";
      }
      const tag = label.current;
      if (tag) {
        const text = find("data-cursor")?.dataset.cursor ?? "";
        if (text) {
          tag.textContent = text;
          tag.style.translate = `${e.clientX + 16}px ${e.clientY + 18}px`;
        }
        tag.style.opacity = text ? "1" : "0";
      }
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || !allowed()) return;
      last = e;
      frame ||= requestAnimationFrame(draw);
    };
    const leave = () => {
      last = null;
      (["magnetic", "tilt", "spotlight"] as const).forEach(release);
      if (label.current) label.current.style.opacity = "0";
    };
    document.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", leave);
      leave();
    };
  }, []);

  return <div ref={label} aria-hidden className="pointer-events-none fixed top-0 left-0 z-[130] rounded-full bg-fg px-2.5 py-1 text-micro font-semibold text-bg opacity-0 transition-opacity duration-150" />;
}

/** Appears once there is a real way back up. */
export function BackToTop({ className }: { className?: string }) {
  const [far, setFar] = useState(false);
  useEffect(() => {
    const read = () => setFar(window.scrollY > 1200);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);
  return (
    <button
      type="button"
      aria-label="Back to top"
      title="Back to top"
      tabIndex={far ? 0 : -1}
      aria-hidden={!far}
      onClick={() => window.scrollTo({ top: 0 })}
      className={cn(
        "glass-panel fixed right-4 bottom-[calc(var(--dock)+14px)] z-30 flex size-11 items-center justify-center rounded-full text-fg transition-[opacity,transform] duration-300 ease-[var(--ease-out-expo)] lg:right-6 lg:bottom-6",
        far ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0",
        className,
      )}
    >
      <ArrowUp className="size-5" />
    </button>
  );
}
