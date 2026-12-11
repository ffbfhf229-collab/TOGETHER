"use client";

import { useState, useSyncExternalStore } from "react";
import { motion } from "motion/react";
import {
  AlertTriangle, AppWindow, BellRing, CheckCircle2, Cloud, Compass, Download, Laptop, Lock, Monitor, MonitorSmartphone, MoreHorizontal, MoreVertical, PlusSquare, RefreshCw, Share, ShieldCheck, Smartphone, Tablet, WifiOff,
} from "lucide-react";
import { Button, Tabs } from "@/components/ui/core";
import { useToast } from "@/components/ui/toast";
import { useInstall, type Browser, type Platform } from "@/components/install";
import type { DesktopBuild, DesktopReleases } from "@/server/releases";

type DesktopOs = "windows" | "mac" | "other";
const detectOs = (): DesktopOs => (/Windows/i.test(navigator.userAgent) ? "windows" : /Macintosh|Mac OS X/i.test(navigator.userAgent) ? "mac" : "other");
const never = () => () => {};
const mb = (bytes: number | null) => (bytes ? `${Math.round(bytes / 1048576)} MB` : null);
const meta = (b: DesktopBuild) => [b.version && `Version ${b.version}`, mb(b.size)].filter(Boolean).join(" · ");

const PLATFORMS: { value: Platform; label: string }[] = [
  { value: "ios", label: "iPhone & iPad" },
  { value: "android", label: "Android" },
  { value: "desktop", label: "Computer" },
];

type Step = { icon: React.ReactNode; text: React.ReactNode };

function steps(platform: Platform, browser: Browser | null, canPrompt: boolean): { title: string; note?: string; items: Step[] } {
  if (browser === "inapp") {
    const real = platform === "ios" ? "Safari" : platform === "android" ? "Chrome" : "your browser";
    return {
      title: `Open TOGETHER in ${real} first`,
      note: "You're in the built-in browser of another app (for example Instagram or TikTok). It can't install apps.",
      items: [
        { icon: <MoreHorizontal />, text: <>Tap the <strong>⋯</strong> or <strong>⋮</strong> menu of this screen.</> },
        { icon: <Compass />, text: <>Choose <strong>Open in {real}</strong> (sometimes called <strong>Open in browser</strong>).</> },
        { icon: <Download />, text: <>Come back to this page there and follow the steps.</> },
      ],
    };
  }
  if (platform === "ios") {
    return {
      title: "Add TOGETHER to your Home Screen",
      note: "Works in Safari. On iOS 16.4 or later you can also use the Share menu of Chrome or Edge.",
      items: [
        { icon: <Share />, text: <>Tap <strong>Share</strong> in the toolbar.</> },
        { icon: <PlusSquare />, text: <>Scroll down and choose <strong>Add to Home Screen</strong>.</> },
        { icon: <CheckCircle2 />, text: <>Tap <strong>Add</strong>. TOGETHER opens full screen from your Home Screen.</> },
      ],
    };
  }
  if (platform === "android") {
    return {
      title: "Install TOGETHER on Android",
      note: browser === "firefox" ? "In Firefox, open the menu and choose Install." : "Works in Chrome, Edge and Samsung Internet.",
      items: [
        ...(canPrompt ? [{ icon: <Download />, text: <>Tap <strong>Install app</strong> above.</> }] : []),
        { icon: <MoreVertical />, text: <>{canPrompt ? "Or open" : "Open"} the browser menu <strong>⋮</strong> and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</> },
        { icon: <CheckCircle2 />, text: <>Confirm. TOGETHER appears with your other apps.</> },
      ],
    };
  }
  if (browser === "safari") {
    return {
      title: "Add TOGETHER to your Dock",
      note: "Needs Safari 17 on macOS Sonoma or later.",
      items: [
        { icon: <AppWindow />, text: <>In the menu bar choose <strong>File → Add to Dock</strong>.</> },
        { icon: <CheckCircle2 />, text: <>Click <strong>Add</strong>. TOGETHER opens in its own window.</> },
      ],
    };
  }
  if (browser === "firefox") {
    return {
      title: "Use Chrome, Edge or Safari to install",
      note: "Firefox on computers can't install web apps. TOGETHER works fully in this tab, or install it with another browser.",
      items: [
        { icon: <Laptop />, text: <>Open <strong>{typeof window !== "undefined" ? window.location.host : "this site"}/download</strong> in Chrome, Edge or Safari.</> },
        { icon: <Download />, text: <>Click <strong>Install app</strong>.</> },
      ],
    };
  }
  return {
    title: "Install TOGETHER on your computer",
    note: "Works in Chrome and Edge on Windows, macOS, Linux and ChromeOS.",
    items: [
      ...(canPrompt ? [{ icon: <Download />, text: <>Click <strong>Install app</strong> above.</> }] : []),
      { icon: <AppWindow />, text: <>{canPrompt ? "Or click" : "Click"} the install icon at the right end of the address bar, or open the browser menu and choose <strong>Install TOGETHER</strong>.</> },
      { icon: <CheckCircle2 />, text: <>TOGETHER opens in its own window and appears in your apps.</> },
    ],
  };
}

const BENEFITS = [
  { icon: <Cloud />, title: "One account everywhere", text: "Sign in once. Posts, friends, messages and settings are the same on the website and in the app." },
  { icon: <MonitorSmartphone />, title: "Full screen, one tap away", text: "Opens from your home screen or dock without browser bars." },
  { icon: <BellRing />, title: "Alerts while it's open", text: "Message and call alerts while TOGETHER is running, even in the background." },
  { icon: <WifiOff />, title: "Graceful offline", text: "Loads instantly and tells you clearly when you lose the connection." },
  { icon: <RefreshCw />, title: "Always up to date", text: "The app loads the latest TOGETHER every time you open it. No store updates needed." },
  { icon: <ShieldCheck />, title: "Same privacy", text: "The app is TOGETHER itself: same security, same data controls." },
];

export function DownloadView({ releases }: { releases: DesktopReleases }) {
  const { platform, browser, standalone, desktopApp, canPrompt, secure, prompt } = useInstall();
  const os = useSyncExternalStore(never, detectOs, () => null);
  const macBuilds = [releases.macArm64, releases.macX64].filter((b): b is DesktopBuild => !!b);
  // The installer for this computer, if one has been built and published.
  const native = platform === "desktop" && browser !== "inapp" ? (os === "windows" ? releases.windows : os === "mac" ? (macBuilds[0] ?? null) : null) : null;
  const toast = useToast();
  const [picked, setPicked] = useState<Platform | null>(null);
  const current = picked ?? platform ?? "desktop";
  const guide = steps(current, current === platform ? browser : current === "ios" ? "safari" : "chromium", current === platform && canPrompt);
  // With a desktop installer on offer, the browser install is the alternative.
  if (current === "desktop" && (releases.windows || macBuilds.length) && browser !== "inapp") guide.title = "Or install it from your browser";
  const blocked = !standalone && (browser === "inapp" || !secure);
  const deviceIcon = current === "ios" ? <Tablet /> : current === "android" ? <Smartphone /> : <Laptop />;

  const install = async () => {
    const ok = await prompt();
    if (ok) toast.success("TOGETHER is being installed");
  };

  return (
    <main className="mx-auto max-w-5xl px-5 pt-12 pb-20 sm:pt-16">
      <section className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr]">
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}>
          <p className="text-caption font-semibold tracking-[0.14em] text-accent uppercase">Download</p>
          <h1 className="mt-3 text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.04] font-semibold tracking-[-0.035em]">
            TOGETHER,<br />right on your home screen.
          </h1>
          <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-fg-2">
            Install the TOGETHER app on your phone, tablet or computer. It&apos;s the same TOGETHER as the website: one account, the same friends, messages and clubs.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {standalone ? (
              <span className="inline-flex h-13 items-center gap-2 rounded-2xl bg-success-soft px-5 text-body font-semibold text-success">
                <CheckCircle2 className="size-5" /> {desktopApp ? "You're using the TOGETHER desktop app" : "You're using the installed app"}
              </span>
            ) : native ? (
              <a
                href={os === "mac" && macBuilds.length > 1 ? "#desktop" : native.url}
                download={os === "mac" && macBuilds.length > 1 ? undefined : native.file}
                className="inline-flex h-13 items-center gap-2 rounded-2xl bg-accent-gradient px-6 text-body font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_10px_28px_-12px_var(--accent-glow)]"
              >
                <Download className="size-5" /> Download for {os === "mac" ? "Mac" : "Windows"}
              </a>
            ) : canPrompt ? (
              <Button size="lg" onClick={install}><Download className="size-5" /> Install app</Button>
            ) : (
              <a href="#how" className="inline-flex h-13 items-center gap-2 rounded-2xl bg-accent-gradient px-6 text-body font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_10px_28px_-12px_var(--accent-glow)]">
                <Download className="size-5" /> How to install
              </a>
            )}
            {native && !standalone && canPrompt && (
              <Button size="lg" variant="secondary" onClick={install}>Install from browser</Button>
            )}
            <span className="text-caption text-fg-3">{native && !standalone ? [meta(native), "Free"].filter(Boolean).join(" · ") : "Free · No app store needed"}</span>
          </div>
          {blocked && (
            <p role="status" className="mt-5 flex max-w-lg items-start gap-2.5 rounded-2xl bg-warning-soft px-4 py-3 text-callout leading-relaxed text-fg">
              {browser === "inapp" ? <Compass className="mt-0.5 size-4 shrink-0 text-warning" /> : <Lock className="mt-0.5 size-4 shrink-0 text-warning" />}
              <span>
                {browser === "inapp"
                  ? "This browser can't install apps. Open this page in Safari or Chrome to install TOGETHER."
                  : "This connection isn't secure (http), so your browser can only add a shortcut, not install the app. Installing works on the real https address of TOGETHER."}
              </span>
            </p>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1], delay: 0.1 }}
          className="relative mx-auto w-full max-w-sm"
        >
          <div aria-hidden className="absolute inset-6 -z-10 rounded-full bg-[radial-gradient(closest-side,var(--accent-glow),transparent)] opacity-40 blur-2xl" />
          <div className="glass-panel rounded-[36px] p-8 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/app-original-512.png" alt="TOGETHER app icon" className="mx-auto size-28 animate-float rounded-[30px] shadow-[0_20px_40px_-16px_rgba(0,0,0,0.5)]" />
            <p className="mt-6 text-xl font-semibold">TOGETHER</p>
            <p className="mt-1 text-callout text-fg-3">Friends · Clubs · Events</p>
            <div className="mt-6 grid grid-cols-3 gap-2 text-micro font-medium text-fg-2">
              {[{ i: <Smartphone />, l: "Phone" }, { i: <Tablet />, l: "Tablet" }, { i: <Laptop />, l: "Computer" }].map((d) => (
                <span key={d.l} className="flex flex-col items-center gap-1.5 rounded-2xl bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] py-3 [&_svg]:size-5">{d.i}{d.l}</span>
              ))}
            </div>
          </div>
        </motion.div>
      </section>

      <section id="how" className="mt-20 scroll-mt-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold">How to install</h2>
            <p className="mt-1 text-body text-fg-2">{platform ? <>We detected <strong className="text-fg">{PLATFORMS.find((p) => p.value === platform)?.label}</strong>. Pick another device if you like.</> : "Choose your device."}</p>
          </div>
          <Tabs value={current} onChange={setPicked} items={PLATFORMS} />
        </div>
        {current === "desktop" && <DesktopApps releases={releases} os={os} />}
        <motion.div key={current} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="mt-6 grid gap-6 rounded-[28px] border border-line bg-surface p-6 shadow-card sm:p-8 md:grid-cols-[220px_1fr]">
          <div className="flex flex-col items-start gap-3">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-accent-soft text-accent [&_svg]:size-7">{deviceIcon}</span>
            <h3 className="text-lg font-semibold">{guide.title}</h3>
            {guide.note && <p className="text-callout text-fg-3">{guide.note}</p>}
            {current === platform && canPrompt && !standalone && current !== "ios" && (
              <Button onClick={install} className="mt-1"><Download className="size-4" /> Install app</Button>
            )}
          </div>
          <ol className="space-y-3">
            {guide.items.map((s, i) => (
              <li key={i} className="reveal flex items-start gap-4 rounded-2xl bg-surface-2/60 p-4" style={{ ["--i" as string]: i }}>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface text-callout font-semibold text-accent shadow-card">{i + 1}</span>
                <span className="flex flex-1 items-center gap-3 pt-1.5 text-body leading-relaxed text-fg-2 [&_strong]:font-semibold [&_strong]:text-fg">
                  <span className="hidden shrink-0 text-fg-3 sm:inline-flex [&_svg]:size-5">{s.icon}</span>
                  <span>{s.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </motion.div>
      </section>

      <section className="mt-16">
        <h2 className="text-2xl font-semibold">Why install</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {BENEFITS.map((b, i) => (
            <div key={b.title} className="reveal lift rounded-[24px] border border-line bg-surface p-5 shadow-card" style={{ ["--i" as string]: i }}>
              <span className="flex size-11 items-center justify-center rounded-2xl bg-accent-soft text-accent [&_svg]:size-5">{b.icon}</span>
              <h3 className="mt-4 font-semibold">{b.title}</h3>
              <p className="mt-1 text-callout leading-relaxed text-fg-2">{b.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-16 rounded-[28px] border border-dashed border-line-strong p-6 sm:p-8">
        <h2 className="text-lg font-semibold">App Store and Google Play</h2>
        <p className="mt-2 max-w-2xl text-body leading-relaxed text-fg-2">
          Native apps for iOS and Android are planned but not published yet, so there are no store links here. Until then, the installed app above is the official TOGETHER app. When the store apps launch, you&apos;ll sign in with the same account and everything will be there.
        </p>
      </section>
    </main>
  );
}

/** The desktop installers, Windows and Mac, each only when a real build exists. */
function DesktopApps({ releases, os }: { releases: DesktopReleases; os: DesktopOs | null }) {
  const win = releases.windows;
  const macs = [
    { build: releases.macArm64, label: "Apple silicon (M1 and later)" },
    { build: releases.macX64, label: "Intel" },
  ].filter((m): m is { build: DesktopBuild; label: string } => !!m.build);
  const order = os === "mac" ? ["mac", "windows"] : ["windows", "mac"];

  const cards = {
    windows: (
      <div key="windows" className="flex flex-col rounded-[24px] border border-line bg-surface p-6 shadow-card">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Monitor className="size-5" /></span>
          <div>
            <h3 className="font-semibold">TOGETHER for Windows</h3>
            <p className="text-micro text-fg-3">Windows 10 and 11, 64-bit</p>
          </div>
        </div>
        {win ? (
          <>
            <ul className="mt-4 space-y-1.5 text-callout text-fg-2">
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />Installs for your Windows account, no administrator rights needed</li>
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />Adds TOGETHER to the Start menu and your desktop</li>
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />Its own window; you stay signed in between starts</li>
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />Remove it any time in Settings → Apps</li>
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <a href={win.url} download={win.file} className="press inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-callout font-semibold text-white">
                <Download className="size-4" /> Download for Windows
              </a>
              <span className="text-micro text-fg-3">{meta(win)}</span>
            </div>
            {!win.signed && (
              <p className="mt-4 flex items-start gap-2 rounded-2xl bg-warning-soft px-3.5 py-2.5 text-micro leading-relaxed text-fg">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>
                  This build isn&apos;t code-signed yet, so Windows may show <strong>Windows protected your PC</strong>. Check the file&apos;s fingerprint below, then choose <strong>More info → Run anyway</strong>.
                </span>
              </p>
            )}
            {win.sha256 && <Fingerprint file={win.file} sha256={win.sha256} />}
          </>
        ) : (
          <p className="mt-4 text-callout leading-relaxed text-fg-2">There&apos;s no Windows download yet. Install TOGETHER from Edge or Chrome instead: the steps are below.</p>
        )}
      </div>
    ),
    mac: (
      <div key="mac" className="flex flex-col rounded-[24px] border border-line bg-surface p-6 shadow-card">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Laptop className="size-5" /></span>
          <div>
            <h3 className="font-semibold">TOGETHER for Mac</h3>
            <p className="text-micro text-fg-3">macOS 12 or later</p>
          </div>
        </div>
        {macs.length ? (
          <>
            <ul className="mt-4 space-y-1.5 text-callout text-fg-2">
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />Open the download and drag TOGETHER to Applications</li>
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />Its own window; you stay signed in between starts</li>
            </ul>
            <div className="mt-5 space-y-2">
              {macs.map((m) => (
                <div key={m.label} className="flex flex-wrap items-center gap-3">
                  <a href={m.build.url} download={m.build.file} className="press inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-callout font-semibold text-white">
                    <Download className="size-4" /> {m.label}
                  </a>
                  <span className="text-micro text-fg-3">{meta(m.build)}</span>
                </div>
              ))}
            </div>
            {macs.some((m) => !m.build.signed) && (
              <p className="mt-4 flex items-start gap-2 rounded-2xl bg-warning-soft px-3.5 py-2.5 text-micro leading-relaxed text-fg">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>This build isn&apos;t notarized by Apple yet. The first time, Control-click TOGETHER in Applications and choose <strong>Open</strong>.</span>
              </p>
            )}
          </>
        ) : (
          <p className="mt-4 text-callout leading-relaxed text-fg-2">There&apos;s no Mac download yet. Add TOGETHER to your Dock from Safari, or install it from Chrome: the steps are below.</p>
        )}
      </div>
    ),
  } as const;

  return (
    <div id="desktop" className="mt-6 grid scroll-mt-24 gap-4 md:grid-cols-2">
      {order.map((k) => cards[k as keyof typeof cards])}
    </div>
  );
}

function Fingerprint({ file, sha256 }: { file: string; sha256: string }) {
  return (
    <details className="group mt-3 text-micro text-fg-3">
      <summary className="cursor-pointer select-none font-medium text-fg-2 hover:text-fg">Check the download (SHA-256)</summary>
      <p className="mt-2 break-all rounded-xl bg-surface-2 px-3 py-2 font-mono text-[11px] text-fg-2">{sha256}</p>
      <p className="mt-2 leading-relaxed">
        In PowerShell: <code className="font-mono text-fg-2">Get-FileHash .\{file}</code>. The result should match exactly.
      </p>
    </details>
  );
}
