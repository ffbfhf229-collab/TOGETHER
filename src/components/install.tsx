"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Download, RefreshCw, X } from "lucide-react";
import type { DesktopReleases } from "@/server/releases";
import { cn } from "@/lib/cn";

/**
 * Installable web app (PWA). The browser's install prompt is captured as early
 * as possible by the inline script in app/layout.tsx (window.__tgInstall), so
 * the "Install app" button works even when the event fires before React loads.
 */
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
declare global {
  interface Window {
    __tgInstall?: InstallPromptEvent | null;
    /** Set by the TOGETHER desktop app (desktop/preload.cjs). */
    togetherDesktop?: { isDesktop: true; platform: string };
  }
}

export const INSTALL_EVENT = "tg-install-change";

/** One primary action: use the real browser prompt, otherwise the platform's install guide. */
export function DownloadTogetherButton({ className, releases }: { className?: string; releases?: DesktopReleases }) {
  const { standalone, canPrompt, prompt, platform, browser } = useInstall();
  const os = useSyncExternalStore(subscribe, () => /Windows/i.test(navigator.userAgent) ? "windows" : /Macintosh/i.test(navigator.userAgent) ? "mac" : "other", () => "other");
  const native = platform === "desktop" && browser !== "inapp" && releases ? os === "windows" ? releases.windows : os === "mac" ? releases.macArm64 && releases.macX64 ? null : releases.macArm64 ?? releases.macX64 : null : null;
  const [error, setError] = useState("");
  if (standalone) return <Link href="/home" className={cn("press inline-flex h-12 items-center rounded-control bg-surface-2 px-6 text-callout font-semibold", className)}>Open TOGETHER</Link>;
  const label = "Download TOGETHER";
  if (native) return <a className={cn("press inline-flex h-12 items-center gap-2 rounded-control bg-accent px-6 text-callout font-semibold text-on-accent", className)} href={native.url} download={native.file}><Download className="size-4" />{label}</a>;
  return <span className="inline-flex flex-col gap-2">{canPrompt ? <button type="button" className={cn("press inline-flex h-12 items-center justify-center gap-2 rounded-control bg-accent px-6 text-callout font-semibold text-on-accent", className)} onClick={() => { setError(""); void prompt().catch(() => setError("Installation is unavailable. Open the download page for your browser’s instructions.")); }}><Download className="size-4" />{label}</button> : <Link href="/download" className={cn("press inline-flex h-12 items-center justify-center gap-2 rounded-control bg-surface-2 px-6 text-callout font-semibold text-fg", className)}><Download className="size-4" />{label}</Link>}{error && <Link className="text-caption text-fg-2 max-w-xs" href="/download">{error}</Link>}</span>;
}

export type Platform = "ios" | "android" | "desktop";
/** "inapp": the built-in browser of another app (Instagram, TikTok…), which can't install web apps. */
export type Browser = "safari" | "chromium" | "firefox" | "samsung" | "inapp" | "other";

function subscribe(cb: () => void) {
  window.addEventListener(INSTALL_EVENT, cb);
  const mq = matchMedia("(display-mode: standalone)");
  mq.addEventListener("change", cb);
  return () => {
    window.removeEventListener(INSTALL_EVENT, cb);
    mq.removeEventListener("change", cb);
  };
}

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac with touch.
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

function detectBrowser(): Browser {
  const ua = navigator.userAgent;
  if (/FBAN|FBAV|FB_IAB|Instagram|musical_ly|BytedanceWebview|TikTok|Snapchat|LinkedInApp|Line\/|Twitter|Pinterest|; wv\)/i.test(ua)) return "inapp";
  if (/SamsungBrowser/i.test(ua)) return "samsung";
  if (/Firefox|FxiOS/i.test(ua)) return "firefox";
  if (/CriOS|EdgiOS/i.test(ua)) return "other"; // Chrome/Edge on iOS use Safari's engine and Share menu.
  if (/Chrome|Chromium|Edg\//i.test(ua)) return "chromium";
  if (/Safari/i.test(ua)) return "safari";
  return "other";
}

/** Inside the TOGETHER desktop app (Electron): its preload script and user agent say so. */
export const isDesktopApp = () => !!window.togetherDesktop?.isDesktop || /TOGETHER-Desktop\//.test(navigator.userAgent);

const isStandalone = () =>
  /TOGETHER-Android\//.test(navigator.userAgent) || isDesktopApp() || matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * Browsers only install web apps over https (localhost counts as secure). Over
 * plain http, for example a phone opening the dev server by its LAN address,
 * they can at most add a bookmark-like shortcut.
 */
const isSecure = () => window.isSecureContext && "serviceWorker" in navigator;

export function useInstall() {
  const platform = useSyncExternalStore<Platform | null>(subscribe, detectPlatform, () => null);
  const browser = useSyncExternalStore<Browser | null>(subscribe, detectBrowser, () => null);
  const standalone = useSyncExternalStore(subscribe, isStandalone, () => false);
  const canPrompt = useSyncExternalStore(subscribe, () => !!window.__tgInstall, () => false);
  const secure = useSyncExternalStore(subscribe, isSecure, () => true);
  const desktopApp = useSyncExternalStore(subscribe, isDesktopApp, () => false);
  /** Shows the browser's own install dialog. Resolves to true if the member installed. */
  const prompt = async () => {
    const e = window.__tgInstall;
    if (!e) return false;
    await e.prompt();
    const { outcome } = await e.userChoice;
    window.__tgInstall = null;
    window.dispatchEvent(new Event(INSTALL_EVENT));
    return outcome === "accepted";
  };
  return { platform, browser, standalone, desktopApp, canPrompt, secure, prompt };
}

const NUDGE_KEY = "tg-install-nudge-dismissed";
const NUDGE_DAYS = 30;
function subscribeNudge(cb: () => void) {
  window.addEventListener(NUDGE_KEY, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(NUDGE_KEY, cb);
    window.removeEventListener("storage", cb);
  };
}

/**
 * A small "Get the app" card for phones, where the navigation has no room for
 * the Download entry. Hidden inside the installed app, in in-app browsers that
 * can't install, and for 30 days after the member closes it.
 */
export function InstallNudge({ className }: { className?: string }) {
  const { platform, browser, standalone, canPrompt, prompt } = useInstall();
  // "server" on the server and during hydration, so the first render matches.
  const dismissedAt = useSyncExternalStore(subscribeNudge, () => localStorage.getItem(NUDGE_KEY) ?? "", () => "server");
  const [now] = useState(() => Date.now());
  const hidden = dismissedAt === "server" || now - Number(dismissedAt || 0) < NUDGE_DAYS * 86_400_000;
  if (hidden || standalone || !platform || platform === "desktop" || browser === "inapp") return null;
  const close = () => {
    localStorage.setItem(NUDGE_KEY, String(Date.now()));
    window.dispatchEvent(new Event(NUDGE_KEY));
  };
  return (
    <div className={cn("frame flex items-center gap-3 p-3", className)} role="region" aria-label="Get the app">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/app-original-192.png" alt="" className="size-10 shrink-0 rounded-[11px]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-callout font-semibold">Get the app</span>
        <span className="block truncate text-micro text-fg-3">{platform === "ios" ? "Add it to your Home Screen" : "No app store needed"}</span>
      </span>
      {canPrompt ? (
        <button type="button" onClick={() => void prompt()} className="press h-9 shrink-0 rounded-full bg-accent px-4 text-callout font-semibold text-on-accent">Install</button>
      ) : (
        <Link href="/download" className="press inline-flex h-9 shrink-0 items-center rounded-full bg-accent px-4 text-callout font-semibold text-on-accent">How</Link>
      )}
      <button type="button" onClick={close} aria-label="Not now" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2 hover:text-fg">
        <X className="size-4" />
      </button>
    </div>
  );
}

/** The build this page was loaded from (next.config.ts stamps every build). */
const BUILD = process.env.TOGETHER_BUILD ?? "";
const CHECK_EVERY = 30 * 60_000;

/**
 * Registers the service worker (production builds only: it would cache dev
 * bundles), and notices when a newer TOGETHER has been deployed while the page
 * was open: it compares this page's build with the server's (/api/version) and
 * offers a reload. Nothing is reloaded without the member's click, so a draft
 * being typed is never lost.
 */
export function PwaSetup() {
  const [newer, setNewer] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let registration: ServiceWorkerRegistration | null = null;
    const register = () => {
      if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((r) => (registration = r))
        .catch(() => null);
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    let last = Date.now();
    const check = async () => {
      if (!BUILD || !navigator.onLine) return;
      last = Date.now();
      try {
        const r = await fetch("/api/version", { cache: "no-store" });
        if (!r.ok) return;
        const { build } = (await r.json()) as { build?: string | null };
        if (build && build !== BUILD) {
          setNewer(true);
          void registration?.update().catch(() => null);
        }
      } catch {
        /* offline or server restarting: try again later */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last > 10 * 60_000) void check();
    };
    const timer = setInterval(check, CHECK_EVERY);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", check); // back from offline: a deploy may have happened meanwhile
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", check);
      window.removeEventListener("load", register);
    };
  }, []);

  if (!newer || dismissed) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--dock,0px)+12px)] z-[110] flex justify-center px-4 lg:bottom-6">
      <div role="status" className="glass-panel glass-strong pointer-events-auto flex max-w-md items-center gap-3 rounded-[16px] py-2 pr-2 pl-4 text-callout text-fg">
        <RefreshCw className="size-4 shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1 font-medium">A new version of TOGETHER is available.</span>
        <button type="button" onClick={() => location.reload()} className="press h-8 shrink-0 rounded-full bg-accent px-3.5 font-semibold text-on-accent">
          Reload
        </button>
        <button type="button" onClick={() => setDismissed(true)} aria-label="Later" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2 hover:text-fg">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

/** "Download app" entry in the navigation; hidden inside the installed app. */
export function DownloadAppLink({ className, compact }: { className?: string; compact?: boolean }) {
  const { standalone } = useInstall();
  if (standalone) return null;
  if (compact) {
    return (
      <Link href="/download" aria-label="Download app" className={cn("inline-flex size-10 items-center justify-center rounded-full text-fg-2 transition hover:bg-surface-2 hover:text-fg", className)}>
        <Download className="size-5" />
      </Link>
    );
  }
  return (
    <Link
      href="/download"
      className={cn(
        "group flex items-center gap-3 rounded-field px-3 py-2.5 transition hover:bg-surface-2",
        className,
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent transition group-hover:scale-105">
        <Download className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-callout font-semibold">Download App</span>
        <span className="block truncate text-micro text-fg-3">Phone, tablet and desktop</span>
      </span>
    </Link>
  );
}
