import { cn } from "@/lib/cn";

/** The TOGETHER mark: an open ring and the "you" dot joining it. */
export function LogoMark({ className, mono }: { className?: string; mono?: boolean }) {
  return (
    <svg viewBox="-4 -4 128 128" className={cn("size-8", className)} aria-hidden>
      <defs>
        <linearGradient id="tg-dot" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7DB8FF" />
          <stop offset="1" stopColor="#2F7BFF" />
        </linearGradient>
      </defs>
      <path d="M 97.855 56.688 A 38 38 0 1 1 63.312 22.145" fill="none" stroke="currentColor" strokeWidth="15" strokeLinecap="round" />
      <circle cx="86.87" cy="33.13" r="12.5" fill={mono ? "currentColor" : "url(#tg-dot)"} />
    </svg>
  );
}

export function Logo({ className, size = "md" }: { className?: string; size?: "sm" | "md" | "lg" }) {
  const mark = size === "lg" ? "size-10" : size === "sm" ? "size-6" : "size-8";
  const text = size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : "text-xl";
  return (
    <span className={cn("inline-flex items-center gap-2.5 text-fg", className)}>
      <LogoMark className={mark} />
      <span className={cn("font-display font-extrabold tracking-[-0.04em]", text)}>TOGETHER</span>
    </span>
  );
}
