"use client";

import Link from "next/link";
import {
  forwardRef, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore,
  type ComponentProps, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { DynamicIcon, type IconName } from "lucide-react/dynamic";
import { Loader2, Sparkles, Crown, BadgeCheck, RotateCw } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";
import { hueOf } from "@/lib/format";
import type { Interest } from "@/lib/types";
import type { Plan } from "@/lib/constants";

// ─── Button ──────────────────────────────────────────────────────────────
// One gradient in the product (primary). Everything else is quiet: tinted
// fills with a hairline, so the primary action is always the obvious one.
export const buttonStyles = cva(
  "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-semibold tracking-[-0.005em] transition-[background-color,color,box-shadow,transform,opacity,filter] duration-150 ease-[var(--ease-standard)] active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-accent-gradient text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.24),inset_0_0_0_1px_rgba(255,255,255,0.06),0_1px_2px_rgba(0,0,0,0.25)] hover:brightness-[1.08] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.28),inset_0_0_0_1px_rgba(255,255,255,0.08),0_8px_24px_-10px_var(--accent-glow)]",
        secondary: "bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--highlight)] hover:bg-surface-3",
        outline: "bg-transparent text-fg shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-surface-2",
        ghost: "bg-transparent text-fg-2 hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] hover:text-fg",
        danger: "bg-danger text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:brightness-110",
        "danger-soft": "bg-danger-soft text-danger hover:bg-[color-mix(in_srgb,var(--danger)_18%,transparent)]",
        inverted: "bg-fg text-bg hover:opacity-90",
        soft: "bg-accent-soft text-accent hover:bg-[color-mix(in_srgb,var(--accent)_20%,transparent)]",
        glass: "glass-panel text-fg hover:brightness-[1.06]",
      },
      size: {
        sm: "h-8 rounded-[var(--radius-control)] px-3 text-caption pointer-coarse:h-9 [&_svg]:size-4",
        md: "h-10 rounded-[11px] px-4 text-callout pointer-coarse:h-11 [&_svg]:size-[18px]",
        lg: "h-12 rounded-[13px] px-5 text-body [&_svg]:size-[18px]",
        icon: "size-10 rounded-full [&_svg]:size-5",
        "icon-sm": "size-8 rounded-full [&_svg]:size-4",
      },
      block: { true: "w-full" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonStyles> & { loading?: boolean };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, block, loading, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={cn(buttonStyles({ variant, size, block }), className)} {...rest}>
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export function ButtonLink({ href, className, variant, size, block, children, ...rest }: ComponentProps<typeof Link> & VariantProps<typeof buttonStyles>) {
  return (
    <Link href={href} className={cn(buttonStyles({ variant, size, block }), className)} {...rest}>
      {children}
    </Link>
  );
}

export function IconButton({ label, className, children, active, tooltip = true, tooltipSide = "bottom", ...rest }: ComponentProps<"button"> & { label: string; active?: boolean; tooltip?: boolean; tooltipSide?: TooltipSide }) {
  const button = (
    <button
      type="button"
      aria-label={label}
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-full text-fg-2 transition-[background-color,color,transform] duration-150 hover:bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] hover:text-fg active:scale-[0.94] disabled:opacity-40 [&_svg]:size-5",
        active && "bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
  return tooltip ? <Tooltip label={label} side={tooltipSide}>{button}</Tooltip> : button;
}

// ─── Tooltip ─────────────────────────────────────────────────────────────
// Small glass label for icon-only controls. Shows on hover (precise pointers)
// and on keyboard focus; the control keeps its own aria-label, so the
// tooltip itself is hidden from assistive technology.
type TooltipSide = "top" | "right" | "bottom" | "left";
const subscribeNothing = () => () => {};

export function Tooltip({ label, side = "top", children, disabled }: { label: ReactNode; side?: TooltipSide; children: ReactElement; disabled?: boolean }) {
  const wrap = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPos(null);
  }, []);
  const show = useCallback((delay: number) => {
    if (disabled) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = wrap.current?.firstElementChild as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const gap = 8;
      const p =
        side === "right" ? { x: r.right + gap, y: r.top + r.height / 2 }
        : side === "left" ? { x: r.left - gap, y: r.top + r.height / 2 }
        : side === "bottom" ? { x: r.left + r.width / 2, y: r.bottom + gap }
        : { x: r.left + r.width / 2, y: r.top - gap };
      setPos(p);
    }, delay);
  }, [disabled, side]);

  useEffect(() => {
    if (!pos) return;
    const off = () => hide();
    window.addEventListener("scroll", off, true);
    window.addEventListener("resize", off);
    return () => {
      window.removeEventListener("scroll", off, true);
      window.removeEventListener("resize", off);
    };
  }, [pos, hide]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const transform = { top: "translate(-50%, -100%)", bottom: "translate(-50%, 0)", right: "translate(0, -50%)", left: "translate(-100%, -50%)" }[side];
  return (
    <span
      ref={wrap}
      className="contents"
      onPointerEnter={(e) => e.pointerType === "mouse" && show(380)}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e) => (e.target as HTMLElement).matches(":focus-visible") && show(0)}
      onBlur={hide}
    >
      {children}
      {mounted && pos && createPortal(
        <span
          aria-hidden
          className="glass-panel glass-strong pointer-events-none fixed z-[120] rounded-[9px] px-2.5 py-1 text-micro font-semibold whitespace-nowrap text-fg animate-fade-in"
          style={{ left: pos.x, top: pos.y, transform }}
        >
          {label}
        </span>,
        document.body,
      )}
    </span>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cn("kbd", className)}>{children}</kbd>;
}

// ─── Form fields ─────────────────────────────────────────────────────────
const fieldBase =
  "w-full rounded-field border border-line bg-surface-2 px-3.5 text-body text-fg shadow-[inset_0_1px_0_var(--highlight)] outline-none transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-fg-3 hover:border-line-strong focus:border-[color-mix(in_srgb,var(--accent)_70%,transparent)] focus:bg-surface focus:shadow-[0_0_0_3px_var(--accent-soft)] disabled:opacity-60 aria-[invalid=true]:border-danger aria-[invalid=true]:shadow-[0_0_0_3px_var(--danger-soft)]";

export function Field({ label, hint, error, children, id, className, optional }: { label?: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; id?: string; className?: string; optional?: boolean }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {label && (
        <label htmlFor={id} className="flex items-baseline justify-between text-caption font-semibold text-fg-2">
          <span>{label}</span>
          {optional && <span className="text-micro font-normal text-fg-3">Optional</span>}
        </label>
      )}
      {children}
      {error ? <p id={id ? `${id}-msg` : undefined} className="text-caption font-medium text-danger" role="alert">{error}</p> : hint ? <p id={id ? `${id}-msg` : undefined} className="text-caption text-fg-3">{hint}</p> : null}
    </div>
  );
}

type InputProps = ComponentProps<"input"> & { label?: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; leading?: ReactNode; trailing?: ReactNode };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ label, hint, error, optional, className, id, leading, trailing, ...rest }, ref) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field label={label} hint={hint} error={error} id={fid} optional={optional}>
      <div className="relative">
        {leading && <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-fg-3 [&_svg]:size-[18px]">{leading}</span>}
        <input ref={ref} id={fid} aria-invalid={!!error} aria-describedby={error || hint ? `${fid}-msg` : undefined} className={cn(fieldBase, "h-11", leading && "pl-11", trailing && "pr-12", className)} {...rest} />
        {trailing && <span className="absolute inset-y-0 right-1.5 flex items-center">{trailing}</span>}
      </div>
    </Field>
  );
});

type TextareaProps = ComponentProps<"textarea"> & { label?: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; counter?: boolean };

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ label, hint, error, optional, className, id, counter, maxLength, value, ...rest }, ref) {
  const auto = useId();
  const fid = id ?? auto;
  const len = typeof value === "string" ? value.length : 0;
  return (
    <Field
      label={label}
      error={error}
      id={fid}
      optional={optional}
      hint={counter && maxLength ? <span className="flex justify-between gap-3"><span>{hint}</span><span className={cn("tabular", len > maxLength * 0.9 && "text-warning")}>{len}/{maxLength}</span></span> : hint}
    >
      <textarea ref={ref} id={fid} aria-invalid={!!error} aria-describedby={error || hint || (counter && maxLength) ? `${fid}-msg` : undefined} maxLength={maxLength} value={value} className={cn(fieldBase, "min-h-28 resize-y py-2.5 leading-relaxed", className)} {...rest} />
    </Field>
  );
});

type SelectProps = ComponentProps<"select"> & { label?: ReactNode; hint?: ReactNode; error?: string; optional?: boolean };

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ label, hint, error, optional, className, id, children, ...rest }, ref) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field label={label} hint={hint} error={error} id={fid} optional={optional}>
      <select
        ref={ref}
        id={fid}
        aria-invalid={!!error}
        className={cn(
          fieldBase,
          "h-11 min-w-0 appearance-none truncate bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-9",
          "bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%237a8191%22 stroke-width=%222%22 stroke-linecap=%22round%22><path d=%22m7 10 5 5 5-5%22/></svg>')]",
          className,
        )}
        {...rest}
      >
        {children}
      </select>
    </Field>
  );
});

export function Switch({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; description?: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-1">
      {(label || description) && (
        <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
          {label && <span className="block text-body font-medium text-fg">{label}</span>}
          {description && <span className="mt-0.5 block text-caption text-fg-3">{description}</span>}
        </label>
      )}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative h-[28px] w-[46px] shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50",
          checked ? "bg-accent" : "bg-surface-3 shadow-[inset_0_0_0_1px_var(--line)]",
        )}
      >
        <span className={cn("absolute top-[3px] left-[3px] size-[22px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-transform duration-200 ease-[var(--ease-standard)]", checked && "translate-x-[18px]")} />
      </button>
    </div>
  );
}

export function Chip({ selected, onClick, children, className, color, disabled }: { selected?: boolean; onClick?: () => void; children: ReactNode; className?: string; color?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      style={selected && color ? { background: `color-mix(in srgb, ${color} 14%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 50%, transparent)` } : undefined}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-callout font-medium transition-[background-color,box-shadow,color,transform] duration-150 active:scale-95 disabled:opacity-40 pointer-coarse:h-10",
        selected
          ? "bg-accent-soft text-fg shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_55%,transparent)]"
          : "bg-surface-2 text-fg-2 shadow-[inset_0_0_0_1px_var(--line)] hover:text-fg hover:shadow-[inset_0_0_0_1px_var(--line-strong)]",
        className,
      )}
    >
      {children}
    </button>
  );
}

// ─── Display ─────────────────────────────────────────────────────────────
export function Card({ className, children, interactive, ...rest }: ComponentProps<"div"> & { interactive?: boolean }) {
  return (
    <div className={cn("surface rounded-card", interactive && "lift", className)} {...rest}>
      {children}
    </div>
  );
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "accent" | "success" | "danger" | "warning"; className?: string }) {
  const tones = {
    neutral: "bg-surface-2 text-fg-2 shadow-[inset_0_0_0_1px_var(--line)]",
    accent: "bg-accent-soft text-accent",
    success: "bg-success-soft text-success",
    danger: "bg-danger-soft text-danger",
    warning: "bg-warning-soft text-warning",
  };
  return <span className={cn("inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-micro font-semibold whitespace-nowrap [&_svg]:size-3.5", tones[tone], className)}>{children}</span>;
}

export function PlanBadge({ plan, className }: { plan: Plan; className?: string }) {
  if (plan === "free") return null;
  return plan === "master" ? (
    <span title="Master" className={cn("inline-flex items-center text-amber-400 [&_svg]:size-3.5", className)}><Crown fill="currentColor" /></span>
  ) : (
    <span title="Plus" className={cn("inline-flex items-center text-accent [&_svg]:size-3.5", className)}><Sparkles fill="currentColor" /></span>
  );
}

export function StaffBadge({ role }: { role?: string }) {
  if (role !== "admin" && role !== "moderator") return null;
  return <span title={role === "admin" ? "TOGETHER team" : "Moderator"} className="inline-flex text-accent [&_svg]:size-3.5"><BadgeCheck /></span>;
}

/** Members' initials sit on a quiet tone derived from their name (never a loud gradient). */
export function Avatar({ src, name, size = 40, className, ring, online }: { src?: string | null; name: string; size?: number; className?: string; ring?: boolean; online?: boolean | null }) {
  const hue = hueOf(name || "?");
  return (
    <span className={cn("relative inline-flex shrink-0 rounded-full", className)} style={{ width: size, height: size }}>
      <span
        className={cn("inline-flex size-full items-center justify-center overflow-hidden rounded-full font-display font-semibold text-white", ring && "ring-2 ring-surface")}
        style={{
          fontSize: Math.max(11, size * 0.4),
          background: src ? "var(--surface-3)" : `linear-gradient(160deg, hsl(${hue} 42% 52%), hsl(${(hue + 28) % 360} 48% 36%))`,
          boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.08)",
        }}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="size-full object-cover" loading="lazy" decoding="async" />
        ) : (
          (name || "?").slice(0, 1).toUpperCase()
        )}
      </span>
      {online && <PresenceDot className="absolute right-0 bottom-0" size={Math.max(9, Math.round(size * 0.26))} />}
    </span>
  );
}

/** A real presence signal (only ever shown when the server says someone is online). */
export function PresenceDot({ className, size = 10 }: { className?: string; size?: number }) {
  return <span aria-label="Online" role="img" className={cn("rounded-full bg-success ring-2 ring-surface", className)} style={{ width: size, height: size }} />;
}

export function InterestIcon({ name, className }: { name: string; className?: string }) {
  return <DynamicIcon name={name as IconName} className={cn("size-4", className)} fallback={() => <Sparkles className={cn("size-4", className)} />} />;
}

export function InterestPill({ interest, selected, onClick, size = "md" }: { interest: Interest; selected?: boolean; onClick?: () => void; size?: "sm" | "md" }) {
  const content = (
    <>
      <span className="inline-flex" style={{ color: interest.color }}>
        <InterestIcon name={interest.icon} className={size === "sm" ? "size-3.5" : "size-4"} />
      </span>
      {interest.name}
    </>
  );
  if (!onClick) {
    return <span className={cn("inline-flex items-center gap-1.5 rounded-full bg-surface-2 font-medium text-fg-2 shadow-[inset_0_0_0_1px_var(--line)]", size === "sm" ? "h-6 px-2.5 text-micro" : "h-8 px-3 text-caption")}>{content}</span>;
  }
  return (
    <Chip selected={selected} onClick={onClick} color={interest.color}>
      {content}
    </Chip>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-label="Loading" className={cn("size-5 animate-spin text-fg-3", className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton rounded-[10px]", className)} />;
}

export function Empty({ icon, title, text, action, className }: { icon?: ReactNode; title: string; text?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-14 text-center animate-fade-in", className)}>
      {icon && (
        <div className="relative mb-5 flex size-14 items-center justify-center rounded-[18px] bg-surface-2 text-fg-2 shadow-[inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--highlight)] [&_svg]:size-6">
          <span aria-hidden className="absolute inset-x-3 -bottom-px h-px bg-gradient-to-r from-transparent via-[color-mix(in_srgb,var(--accent)_70%,transparent)] to-transparent" />
          {icon}
        </div>
      )}
      <h3 className="text-title-3 font-semibold">{title}</h3>
      {text && <p className="mt-1.5 max-w-sm text-callout text-fg-2">{text}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center" role="alert">
      <p className="text-callout text-fg-2">{msg}</p>
      {retry && <Button variant="secondary" size="sm" className="mt-4" onClick={retry}><RotateCw /> Try again</Button>}
    </div>
  );
}

/** Segmented control. Arrow keys move between tabs (roving focus). */
export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; className?: string }) {
  const group = useId();
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const i = items.findIndex((it) => it.value === value);
    const n = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
    onChange(items[n].value);
    (e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[n])?.focus();
  };
  return (
    <div role="tablist" onKeyDown={onKey} className={cn("inline-flex max-w-full overflow-x-auto rounded-[13px] bg-surface-2 p-[3px] shadow-[inset_0_0_0_1px_var(--line)] scrollbar-none", className)}>
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          type="button"
          tabIndex={value === it.value ? 0 : -1}
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cn(
            "relative flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] px-3.5 text-caption font-semibold whitespace-nowrap transition-colors duration-150 pointer-coarse:h-9 [&_svg]:size-4",
            value === it.value ? "text-fg" : "text-fg-3 hover:text-fg",
          )}
        >
          {value === it.value && (
            <motion.span
              layoutId={`tab-${group}`}
              transition={{ type: "spring", stiffness: 560, damping: 42 }}
              className="absolute inset-0 rounded-[10px] bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.2),inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--highlight)] dark:bg-surface-3"
            />
          )}
          <span className="relative flex items-center gap-1.5">
            {it.label}
            {!!it.count && <span className="tabular rounded-full bg-accent px-1.5 text-[11px] leading-[18px] text-white">{it.count > 99 ? "99+" : it.count}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex min-h-8 items-center justify-between gap-3", className)}>
      <h2 className="text-overline-label">{children}</h2>
      {action}
    </div>
  );
}

export function Notice({ tone = "accent", icon, children, className }: { tone?: "accent" | "warning" | "danger" | "success"; icon?: ReactNode; children: ReactNode; className?: string }) {
  const tones = {
    accent: "bg-accent-soft shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_22%,transparent)]",
    warning: "bg-warning-soft shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--warning)_22%,transparent)]",
    danger: "bg-danger-soft shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--danger)_22%,transparent)]",
    success: "bg-success-soft shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--success)_22%,transparent)]",
  };
  const iconTones = { accent: "text-accent", warning: "text-warning", danger: "text-danger", success: "text-success" };
  return (
    <div className={cn("flex gap-3 rounded-[14px] px-4 py-3 text-callout leading-relaxed text-fg", tones[tone], className)}>
      {icon && <span className={cn("mt-0.5 shrink-0 [&_svg]:size-[18px]", iconTones[tone])}>{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
