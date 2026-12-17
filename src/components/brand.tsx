import { cn } from "@/lib/cn";
import { BACK_PATH, FRONT_PATH, MARK_VIEWBOX } from "@/lib/brand-mark.mjs";

/** The ring on its own. Colours follow the theme, so it stays readable on any surface. */
export function LogoMark({ className, mono }: { className?: string; mono?: boolean }) {
  return (
    <svg viewBox={MARK_VIEWBOX} className={cn("size-8", className)} aria-hidden>
      <path d={BACK_PATH} fill={mono ? "currentColor" : "var(--mark-back)"} />
      <path d={FRONT_PATH} fill={mono ? "currentColor" : "var(--mark-front)"} />
    </svg>
  );
}

/** The app icon as people know it from their home screen. */
export function LogoTile({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" className={cn("size-12", className)} aria-hidden>
      <rect width="1024" height="1024" rx="232" fill="#5a14fb" />
      <path d={BACK_PATH} fill="#dac1fc" />
      <path d={FRONT_PATH} fill="#ffffff" />
    </svg>
  );
}

export function Logo({ className, size = "md" }: { className?: string; size?: "sm" | "md" | "lg" }) {
  const mark = size === "lg" ? "size-10" : size === "sm" ? "size-6" : "size-7";
  const text = size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : "text-lg";
  return (
    <span className={cn("inline-flex items-center gap-2 text-fg", className)}>
      <LogoMark className={mark} />
      <span className={cn("font-display font-extrabold tracking-[-0.035em]", text)}>TOGETHER</span>
    </span>
  );
}
