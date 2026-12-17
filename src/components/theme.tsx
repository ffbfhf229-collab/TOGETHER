"use client";

import { useEffect, useSyncExternalStore } from "react";
import useSWR from "swr";
import { Moon, Sun, Monitor, Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { api } from "@/lib/client";
import { BRAND_VERSION } from "@/lib/brand-mark.mjs";
import { ACCENTS, APP_ICON_KEYS, type Accent, type AppIcon, type DensityPref, type GlassPref, type MotionPref, type Preferences } from "@/lib/preferences";

export type ThemePref = "light" | "dark" | "system";

export function applyTheme(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

const THEME_EVENT = "tg-theme-change";
// The device decides until the member picks a theme.
const readPref = (): ThemePref => (localStorage.getItem("tg-theme") as ThemePref) || "dark";
function subscribe(cb: () => void) {
  const mq = matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => {
    if (readPref() === "system") applyTheme("system");
    cb();
  };
  mq.addEventListener("change", onSystem);
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    mq.removeEventListener("change", onSystem);
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useTheme() {
  const pref = useSyncExternalStore<ThemePref>(subscribe, readPref, () => "system");
  const set = (p: ThemePref) => {
    localStorage.setItem("tg-theme", p);
    applyTheme(p);
    window.dispatchEvent(new Event(THEME_EVENT));
  };
  return { pref, set };
}

const noSubscription = () => () => {};
/**
 * False in the server HTML and until React has hydrated. A tap before that has no handler and is lost
 * (seen on iPhone WebKit, which hydrates later), so these controls stay disabled until they work.
 */
function useHydrated() {
  return useSyncExternalStore(noSubscription, () => true, () => false);
}

export function ThemeSwitcher({ className, labels }: { className?: string; labels?: boolean }) {
  const { pref, set } = useTheme();
  const hydrated = useHydrated();
  const opts: { v: ThemePref; icon: React.ReactNode; label: string }[] = [
    { v: "light", icon: <Sun />, label: "Light" },
    { v: "dark", icon: <Moon />, label: "Dark" },
    { v: "system", icon: <Monitor />, label: "System" },
  ];
  return (
    <div className={cn("inline-flex rounded-field bg-surface-2 p-1", className)} role="radiogroup" aria-label="Theme">
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={pref === o.v}
          aria-label={o.label}
          title={o.label}
          disabled={!hydrated}
          onClick={() => set(o.v)}
          className={cn("flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[8px] px-2.5 text-micro font-semibold transition-colors duration-150 [&_svg]:size-4", pref === o.v ? "bg-surface text-fg shadow-[0_1px_2px_rgb(0_0_0/0.12)] dark:bg-surface-3" : "text-fg-3 hover:text-fg")}
        >
          {o.icon}
          {labels && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
}

// ─── Accent colour, motion and app icon ─────────────────────────────────────

const APPEARANCE_EVENT = "tg-appearance-change";
const readAccent = (): Accent => (localStorage.getItem("tg-accent") as Accent) || "blue";
const readMotion = (): MotionPref => (localStorage.getItem("tg-motion") as MotionPref) || "system";
const readGlass = (): GlassPref => (localStorage.getItem("tg-glass") as GlassPref) || "system";
const readDensity = (): DensityPref => (localStorage.getItem("tg-density") === "compact" ? "compact" : "comfortable");
const readIcon = (): AppIcon => {
  const v = localStorage.getItem("tg-icon") as AppIcon | null;
  return v && (APP_ICON_KEYS as string[]).includes(v) ? v : "original";
};

function subscribeAppearance(cb: () => void) {
  window.addEventListener(APPEARANCE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(APPEARANCE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

type Appearance = { accent: Accent; motion: MotionPref; glass: GlassPref; density: DensityPref; appIcon: AppIcon };

/** Applies appearance choices to the document (see the inline script in app/layout.tsx). */
export function applyAppearance(a: Partial<Appearance>) {
  const el = document.documentElement;
  if (a.accent !== undefined) {
    localStorage.setItem("tg-accent", a.accent);
    if (a.accent === "blue") delete el.dataset.accent;
    else el.dataset.accent = a.accent;
  }
  if (a.motion !== undefined) {
    localStorage.setItem("tg-motion", a.motion);
    if (a.motion === "system") delete el.dataset.motion;
    else el.dataset.motion = a.motion;
  }
  if (a.glass !== undefined) {
    localStorage.setItem("tg-glass", a.glass);
    if (a.glass === "system") delete el.dataset.glass;
    else el.dataset.glass = a.glass;
  }
  if (a.density !== undefined) {
    localStorage.setItem("tg-density", a.density);
    if (a.density === "comfortable") delete el.dataset.density;
    else el.dataset.density = a.density;
  }
  if (a.appIcon !== undefined) {
    localStorage.setItem("tg-icon", a.appIcon);
    setFavicon(a.appIcon);
  }
  window.dispatchEvent(new Event(APPEARANCE_EVENT));
}

/** Swaps the browser-tab icon. Installed apps keep the icon they were installed with. */
function setFavicon(icon: AppIcon) {
  const href = `${icon === "original" ? "/icon.svg" : `/icons/app-${icon}.svg`}?v=${BRAND_VERSION}`;
  let link = document.querySelector<HTMLLinkElement>("link[data-tg-icon]");
  if (!link) {
    document.querySelectorAll<HTMLLinkElement>("link[rel~='icon']").forEach((l) => l.remove());
    link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    link.dataset.tgIcon = "";
    document.head.appendChild(link);
  }
  link.href = href;
  // The manifest decides the icon of a newly installed app.
  const manifest = document.querySelector<HTMLLinkElement>("link[rel=manifest]");
  if (manifest) manifest.href = icon === "original" ? "/api/manifest" : `/api/manifest?icon=${icon}`;
}

export function useAppearance() {
  const accent = useSyncExternalStore<Accent>(subscribeAppearance, readAccent, () => "blue");
  const motion = useSyncExternalStore<MotionPref>(subscribeAppearance, readMotion, () => "system");
  const glass = useSyncExternalStore<GlassPref>(subscribeAppearance, readGlass, () => "system");
  const density = useSyncExternalStore<DensityPref>(subscribeAppearance, readDensity, () => "comfortable");
  const appIcon = useSyncExternalStore<AppIcon>(subscribeAppearance, readIcon, () => "original");
  /** Applies immediately and saves to the account so other devices follow. */
  const set = async (a: Partial<Appearance>) => {
    applyAppearance(a);
    await api("/api/settings/preferences", { method: "PATCH", body: a }).catch(() => null);
  };
  return { accent, motion, glass, density, appIcon, set };
}

/** Pulls the account's saved appearance once per session and applies it on this device. */
export function AppearanceSync() {
  const { data } = useSWR<{ preferences: Preferences }>("/api/settings/preferences", { revalidateOnFocus: false });
  const p = data?.preferences;
  useEffect(() => {
    if (!p) return;
    const next: Partial<Appearance> = {};
    if (p.accent !== readAccent()) next.accent = p.accent;
    if (p.motion !== readMotion()) next.motion = p.motion;
    if (p.glass !== readGlass()) next.glass = p.glass;
    if (p.density !== readDensity()) next.density = p.density;
    if (p.appIcon !== readIcon()) next.appIcon = p.appIcon;
    else if (p.appIcon !== "original") setFavicon(p.appIcon);
    if (Object.keys(next).length) applyAppearance(next);
  }, [p]);
  return null;
}

export function AccentPicker({ className }: { className?: string }) {
  const { accent, set } = useAppearance();
  const hydrated = useHydrated();
  return (
    <div className={cn("flex flex-wrap gap-2.5", className)} role="radiogroup" aria-label="Accent colour">
      {ACCENTS.map((a) => (
        <button
          key={a.v}
          type="button"
          role="radio"
          aria-checked={accent === a.v}
          aria-label={a.label}
          title={a.label}
          disabled={!hydrated}
          onClick={() => void set({ accent: a.v })}
          className={cn("relative flex size-10 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-surface transition active:scale-90", accent === a.v ? "ring-2" : "hover:scale-105")}
          style={{ background: a.color, ["--tw-ring-color" as string]: a.color }}
        >
          {accent === a.v && <Check className="size-5" />}
        </button>
      ))}
    </div>
  );
}

// ─── Themes (TOGETHER 2.0) ──────────────────────────────────────────────────
// A theme moves the ground, its ambient light and the surfaces together; the
// accent colour stays the member's own choice. Kept on this device.

export const PALETTES = [
  { v: "midnight", label: "Midnight", text: "Deep violet night, the TOGETHER default.", bg: "#08070e", a: "#6d35ff", b: "#2850ff" },
  { v: "aurora", label: "Aurora", text: "Teal and emerald northern light.", bg: "#05100f", a: "#14c8a0", b: "#2878ff" },
  { v: "ocean", label: "Ocean", text: "Cool blues from the deep sea.", bg: "#050a14", a: "#326eff", b: "#00c8ff" },
  { v: "ember", label: "Ember", text: "Warm rose and amber glow.", bg: "#0f0708", a: "#ff5a3c", b: "#ff2878" },
  { v: "graphite", label: "Graphite", text: "Quiet monochrome, no colour cast.", bg: "#0a0a0b", a: "#5a5a60", b: "#2a2a2e" },
] as const;
export type Palette = (typeof PALETTES)[number]["v"];
const PALETTE_KEYS = PALETTES.map((p) => p.v) as readonly string[];
const PALETTE_EVENT = "tg-palette-change";
const readPalette = (): Palette => {
  const v = localStorage.getItem("tg-palette");
  return v && PALETTE_KEYS.includes(v) ? (v as Palette) : "midnight";
};
function subscribePalette(cb: () => void) {
  window.addEventListener(PALETTE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(PALETTE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function usePalette() {
  const palette = useSyncExternalStore<Palette>(subscribePalette, readPalette, () => "midnight");
  const set = (p: Palette) => {
    localStorage.setItem("tg-palette", p);
    if (p === "midnight") delete document.documentElement.dataset.palette;
    else document.documentElement.dataset.palette = p;
    window.dispatchEvent(new Event(PALETTE_EVENT));
  };
  return { palette, set };
}

/** Theme cards with a small live preview of each ground and its light. */
export function ThemeGallery({ className }: { className?: string }) {
  const { palette, set } = usePalette();
  const hydrated = useHydrated();
  return (
    <div role="radiogroup" aria-label="Theme" className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5", className)}>
      {PALETTES.map((p) => {
        const on = palette === p.v;
        return (
          <button
            key={p.v}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!hydrated}
            onClick={() => set(p.v)}
            className={cn(
              "group press flex flex-col overflow-hidden rounded-[18px] text-left shadow-[inset_0_0_0_1px_var(--line)] transition-[box-shadow,transform] duration-200",
              on ? "shadow-[inset_0_0_0_2px_var(--accent),var(--glow-accent)]" : "hover:-translate-y-0.5 hover:shadow-[inset_0_0_0_1px_var(--line-strong)]",
            )}
          >
            <span aria-hidden className="relative block h-20 overflow-hidden" style={{ background: p.bg }}>
              <span className="absolute -top-6 -left-4 size-24 rounded-full opacity-70 blur-2xl transition-transform duration-700 group-hover:translate-x-3" style={{ background: p.a }} />
              <span className="absolute -right-6 -bottom-8 size-24 rounded-full opacity-50 blur-2xl transition-transform duration-700 group-hover:-translate-x-3" style={{ background: p.b }} />
              <span className="absolute inset-x-3 bottom-3 h-5 rounded-full border border-white/15 bg-white/10 backdrop-blur-sm" />
              <span className="absolute top-3 left-3 h-2 w-10 rounded-full bg-white/70" />
              <span className="absolute top-7 left-3 h-1.5 w-16 rounded-full bg-white/25" />
              {on && <span className="absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full bg-white text-black animate-pop"><Check className="size-4" /></span>}
            </span>
            <span className="px-3 py-2.5">
              <span className="block text-callout font-semibold">{p.label}</span>
              <span className="mt-0.5 block text-micro leading-snug text-fg-3">{p.text}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
