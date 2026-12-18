"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MotionConfig, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Bell,
  AlertTriangle,
  ChartColumn,
  CreditCard,
  Gavel,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Repeat,
  Rocket,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Users,
  X,
  Search,
  Building2,
  MessagesSquare,
  Megaphone,
  PanelLeftClose,
  PanelLeftOpen,
  Coins,
  ShoppingBag,
  Target,
  MessageSquareText,
  BadgeCheck,
} from "lucide-react";
import { api, initials, setCsrf, setUnauthorizedHandler } from "@/lib/client";
import { Modal, ToastProvider } from "./ui";

export type SessionInfo = {
  stage: string;
  owner: { displayName: string; adminId: string; twoFactor: boolean; passwordChangedAt: string | null } | null;
  expiresAt: string;
  idleExpiresAt: string | null;
  warnings: { code: string; message: string }[];
  production: boolean;
};

const NAV: { group: string; items: { href: string; label: string; icon: ReactNode; title?: string }[] }[] = [
  {
    group: "Control",
    items: [
      { href: "/", label: "Overview", icon: <LayoutDashboard /> },
      { href: "/notifications", label: "Notification center", icon: <Bell /> },
      { href: "/users", label: "Users", icon: <Users /> },
      { href: "/moderation", label: "Bans & Moderation", icon: <Gavel /> },
      { href: "/verification", label: "Identity verification", icon: <BadgeCheck /> },
      { href: "/clubs", label: "Clubs", icon: <Building2 /> },
      { href: "/communities", label: "Communities", icon: <MessagesSquare /> },
      { href: "/feedback", label: "Feedback", icon: <MessageSquareText /> },
    ],
  },
  {
    group: "Revenue",
    items: [
      { href: "/payments", label: "Payments", icon: <CreditCard /> },
      { href: "/subscriptions", label: "Subscriptions", icon: <Repeat /> },
      { href: "/analytics", label: "Analytics", icon: <ChartColumn /> },
      { href: "/promotions", label: "Promotions", icon: <Megaphone /> },
      { href: "/ads", label: "Ads", icon: <Megaphone /> },
    ],
  },
  {
    group: "Economy",
    items: [
      { href: "/coins", label: "Coins economy", icon: <Coins /> },
      { href: "/shop", label: "Shop & cosmetics", icon: <ShoppingBag /> },
      { href: "/quests", label: "Quests", icon: <Target /> },
    ],
  },
  {
    group: "System",
    items: [
      { href: "/releases", label: "Updates & Releases", icon: <Rocket /> },
      { href: "/platform", label: "Platform Control", icon: <SlidersHorizontal /> },
      { href: "/security", label: "Security & Audit Logs", icon: <ShieldCheck /> },
      { href: "/settings", label: "Settings", icon: <Settings /> },
    ],
  },
];

const TITLES: [string, string, string][] = [
  ["/feedback/", "Feedback", "One submission, its history and the replies"],
  ["/feedback", "Feedback", "Bug reports, ideas and their status"],
  ["/coins", "Coins economy", "Subscription rewards, balances and the ledger"],
  ["/shop", "Shop & cosmetics", "Items, collections, artwork and purchases"],
  ["/quests", "Quests", "Daily, weekly, special, community and limited quests"],
  ["/clubs", "Clubs", "Verification queue, visibility and membership"],
  ["/communities", "Communities", "Spaces, members and community moderation"],
  ["/promotions", "Promotions", "Paid placements and promotion delivery"],
  ["/ads", "Ads", "Placements, campaigns and ad statistics for FREE members"],
  ["/notifications", "Notification center", "Live queues, security signals and platform attention"],
  ["/users/", "User profile", "Account, moderation history, activity and payments"],
  ["/users", "Users", "Search, filter and act on accounts"],
  ["/moderation", "Bans & Moderation", "Bans, suspensions, reports and appeals"],
  ["/verification", "Identity verification", "Offline eligibility: provider results waiting for your decision"],
  ["/payments", "Payments", "Transactions, balance, payouts and revenue"],
  ["/subscriptions", "Subscriptions", "Plans, renewals and cancellations"],
  ["/analytics", "Analytics", "Growth, engagement and safety trends"],
  ["/releases", "Updates & Releases", "Releases, announcements and deployments"],
  ["/platform", "Platform Control", "Switches, feature flags and system health"],
  ["/security", "Security & Audit Logs", "Sign-ins, sessions and the audit trail"],
  ["/settings", "Settings", "Password, two-factor and profile"],
  ["/", "Overview", "What is happening on TOGETHER"],
];

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

/** Idle sign-out: the server ends idle sessions; this mirrors it in the browser and keeps active ones alive. */
function useSessionWatch(initial: SessionInfo) {
  const [info, setInfo] = useState(initial);
  const lastTouch = useRef(0);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async (background: boolean) => {
    try {
      const r = await api<SessionInfo>("/api/auth/session", { background });
      setInfo(r);
      if (!background) lastTouch.current = Date.now();
    } catch {
      /* 401 is handled globally */
    }
  }, []);

  useEffect(() => {
    lastTouch.current = Date.now();
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    const poll = setInterval(() => refresh(true), 60_000);
    // Real activity (keys, clicks) keeps the session alive, at most once every 2 minutes.
    const onActivity = () => {
      if (Date.now() - lastTouch.current > 120_000) {
        lastTouch.current = Date.now();
        refresh(false);
      }
    };
    window.addEventListener("pointerdown", onActivity);
    window.addEventListener("keydown", onActivity);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
    };
  }, [refresh]);

  const ends = Math.min(new Date(info.expiresAt).getTime(), info.idleExpiresAt ? new Date(info.idleExpiresAt).getTime() : Infinity);
  useEffect(() => {
    if (now >= ends) window.location.replace("/login?ended=1");
  }, [now, ends]);

  return { info, msLeft: ends - now, stay: () => refresh(false), idle: info.idleExpiresAt ? new Date(info.idleExpiresAt).getTime() <= ends : false };
}

export function Shell({ csrf, session, children }: { csrf: string; session: SessionInfo; children: ReactNode }) {
  // Set before any child renders, so the first write already carries the token.
  useState(() => setCsrf(csrf));
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [command, setCommand] = useState(false);
  const [query, setQuery] = useState("");
  const collapsed = useSyncExternalStore(watchCollapsed, readCollapsed, () => false);
  const mobile = useSyncExternalStore(watchMobile, readMobile, () => false);
  const sidebarRef = useRef<HTMLElement>(null);
  const { info, msLeft, stay, idle } = useSessionWatch(session);

  useEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommand((value) => !value);
      }
    };
    document.addEventListener("keydown", shortcuts);
    return () => document.removeEventListener("keydown", shortcuts);
  }, []);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sidebarRef.current?.querySelector<HTMLElement>("button, a[href]")?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key !== "Tab") return;
      const items = [...(sidebarRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") ?? [])].filter((el) => el.getClientRects().length);
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", trap);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", trap); previous?.focus(); };
  }, [open]);

  useEffect(() => {
    setUnauthorizedHandler(() => window.location.replace("/login?ended=1"));
  }, []);
  const [menuPath, setMenuPath] = useState(path);
  if (menuPath !== path) {
    setMenuPath(path);
    setOpen(false);
    setMenu(false);
    setCommand(false);
  }
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as HTMLElement).closest(".owner-menu")) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);

  const logout = async () => {
    setLeaving(true);
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.replace("/login?signed_out=1");
    }
  };

  const [, title, subtitle] = TITLES.find(([p]) => (p === "/" ? path === "/" : p.endsWith("/") ? path.startsWith(p) : isActive(path, p))) ?? TITLES[TITLES.length - 1];
  const name = info.owner?.displayName ?? "Owner";
  const dayPart = useSyncExternalStore(everyMinute, partOfDay, () => null);
  const heading = path === "/" && dayPart ? `Good ${dayPart}, ${name.split(/\s+/)[0]}` : title;
  const minutesLeft = Math.max(0, Math.ceil(msLeft / 60_000));

  return (
    <MotionConfig reducedMotion="user" transition={{ duration: .26, ease: [.16, 1, .3, 1] }}>
    <ToastProvider>
      <a className="skip-link" href="#console-content">Skip to content</a>
      <div className={`app${collapsed ? " is-collapsed" : ""}`}>
        <aside ref={sidebarRef} inert={mobile && !open || undefined} aria-hidden={mobile && !open || undefined} role={mobile && open ? "dialog" : undefined} aria-modal={mobile && open || undefined} className={`sidebar${open ? " open" : ""}`} aria-label="Main navigation">
          <div className="brand">
            <div className="brand-mark">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon.svg" width="36" height="36" alt="" style={{ borderRadius: 10 }} />
            </div>
            <span>
              TOGETHER
              <small>Control center</small>
            </span>
            {open && (
              <button className="btn ghost sm icon" style={{ marginLeft: "auto" }} onClick={() => setOpen(false)} aria-label="Close menu">
                <X size={16} />
              </button>
            )}
          </div>
          <nav>
            {NAV.map((g) => (
              <div key={g.group}>
                <div className="nav-label">{g.group}</div>
                {g.items.map((it) => (
                  <Link key={it.href} href={it.href} className="nav-item" aria-current={isActive(path, it.href) ? "page" : undefined} title={it.label}>
                    {isActive(path, it.href) && <motion.span layoutId="admin-nav" className="nav-indicator" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                    {it.icon}
                    <span className="text">{it.label}</span>
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-foot">
            <button type="button" className="btn ghost collapse-button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => toggleCollapsed(!collapsed)}>{collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}<span className="collapse-label">Collapse sidebar</span></button>
            <div className="owner-card">
              <div className="avatar" aria-hidden>
                {initials(name)}
              </div>
              <div className="meta">
                <b>{name}</b>
                <span>Owner{info.owner?.twoFactor ? " · 2FA on" : ""}</span>
              </div>
              <button className="btn ghost sm icon" onClick={logout} disabled={leaving} aria-label="Sign out" title="Sign out" data-testid="logout">
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </aside>
        {open && <div className="scrim" onClick={() => setOpen(false)} aria-hidden />}

        <div className="main">
          <header className="topbar">
            <button className="btn ghost icon menu-button" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu size={18} />
            </button>
            <div>
              <h1>{heading}</h1>
              <p className="hide-sm">{subtitle}</p>
            </div>
            <div className="spacer" />
            <button className="btn search-launch" onClick={() => { setQuery(""); setCommand(true); }} aria-label="Quick navigation"><Search size={14} /> Jump to… <kbd>⌘ K</kbd></button>
            <span className={`env-pill hide-sm${info.production ? " prod" : ""}`} title={info.production ? "Production rules are enforced." : "Development mode: production rules are not enforced."}>
              <span className="dot" />
              {info.production ? "Production" : "Development"}
            </span>
            <Link href="/notifications" className="btn ghost icon" aria-label="Notification center"><Bell size={17} /></Link>
            <ThemeToggle />
            <div className="owner-menu" style={{ position: "relative" }}>
              <button className="btn ghost" onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} data-testid="owner-menu">
                <span className="avatar" style={{ width: 28, height: 28, fontSize: 11 }} aria-hidden>
                  {initials(name)}
                </span>
                <span className="hide-sm">{name}</span>
              </button>
              {menu && (
                <div className="menu" role="menu" style={{ right: 0, top: "calc(100% + 6px)" }}>
                  <div className="menu-head">
                    <b>{name}</b>
                    <span className="faint mono" style={{ fontSize: 11 }}>
                      Session ends in {minutesLeft} min
                    </span>
                  </div>
                  <hr />
                  <Link role="menuitem" href="/settings">
                    <KeyRound size={15} /> Password & 2FA
                  </Link>
                  <Link role="menuitem" href="/security">
                    <ShieldCheck size={15} /> Sessions & audit
                  </Link>
                  <hr />
                  <button role="menuitem" onClick={logout} disabled={leaving}>
                    <LogOut size={15} /> Sign out
                  </button>
                </div>
              )}
            </div>
          </header>

          <main className="content" id="console-content" tabIndex={-1} inert={open || undefined}>
            {info.warnings.map((w) => (
              <div className="banner" role="status" key={w.code} data-testid={`warning-${w.code}`}>
                <AlertTriangle size={16} />
                <span>
                  {w.message} <Link href="/settings">Open settings</Link>
                </span>
              </div>
            ))}
            {msLeft > 0 && msLeft < 3 * 60_000 && (
              <div className="banner critical" role="alert">
                <AlertTriangle size={16} />
                <span>
                  {idle ? (
                    <>
                      You will be signed out in {minutesLeft} min because of inactivity.{" "}
                      <button className="btn sm" onClick={stay} style={{ marginLeft: 6 }}>
                        Stay signed in
                      </button>
                    </>
                  ) : (
                    <>This session reaches its time limit in {minutesLeft} min. You will need to sign in again.</>
                  )}
                </span>
              </div>
            )}
            <div className="page-enter" key={path}>
              {children}
            </div>
          </main>
        </div>
      </div>
      <Modal open={command} onClose={() => setCommand(false)} title="Go somewhere" description="Find a workspace in your control center.">
        <input className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Find admin page" placeholder="Search pages…" />
        <nav className="command-list" aria-label="Quick navigation results">
          {NAV.flatMap((group) => group.items.filter((item) => `${item.label} ${group.group}`.toLowerCase().includes(query.toLowerCase())).map((item) => <Link className="command-item" href={item.href} key={item.href} onClick={() => setCommand(false)}>{item.icon}<span>{item.label}</span><small>{group.group}</small></Link>))}
          {!NAV.some((group) => group.items.some((item) => `${item.label} ${group.group}`.toLowerCase().includes(query.toLowerCase()))) && <p className="faint">No pages match. Try “users”, “payments” or “security”.</p>}
        </nav>
      </Modal>
    </ToastProvider>
    </MotionConfig>
  );
}

const COLLAPSE_EVENT = "tga:sidebar";
function readMobile() { return matchMedia("(max-width: 760px)").matches; }
function watchMobile(cb: () => void) { const mq = matchMedia("(max-width: 760px)"); mq.addEventListener("change", cb); return () => mq.removeEventListener("change", cb); }
function readCollapsed() { try { return localStorage.getItem("tga-sidebar") === "collapsed"; } catch { return false; } }
function watchCollapsed(cb: () => void) { window.addEventListener(COLLAPSE_EVENT, cb); return () => window.removeEventListener(COLLAPSE_EVENT, cb); }
function toggleCollapsed(value: boolean) { try { localStorage.setItem("tga-sidebar", value ? "collapsed" : "expanded"); } catch { /* Optional local preference. */ } window.dispatchEvent(new Event(COLLAPSE_EVENT)); }

/* ------------------------------------------------------------------ greeting + theme */
function partOfDay() {
  const h = new Date().getHours();
  return h >= 5 && h < 12 ? "morning" : h >= 12 && h < 18 ? "afternoon" : "evening";
}
function everyMinute(cb: () => void) {
  const t = setInterval(cb, 60_000);
  return () => clearInterval(t);
}

type Theme = "light" | "dark";
const readTheme = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
function watchTheme(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}

/** Light/dark switch. The choice is a plain appearance cookie read by the root layout, so pages render in it without a flash. */
function ThemeToggle() {
  const theme = useSyncExternalStore(watchTheme, readTheme, (): Theme => "dark");
  const next: Theme = theme === "dark" ? "light" : "dark";
  const apply = (preference: Theme | "system" = next) => {
    const root = document.documentElement;
    const resolved = preference === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : preference;
    root.dataset.themePreference = preference;
    root.dataset.theme = resolved;
    root.classList.remove("light", "dark");
    root.classList.add(resolved);
    root.style.colorScheme = resolved;
    document.cookie = `tga_theme=${preference}; Path=/; Max-Age=31536000; SameSite=Strict${location.protocol === "https:" ? "; Secure" : ""}`;
  };
  const toggle = () => {
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
    if (doc.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(() => apply());
    else apply();
  };
  const label = next === "light" ? "Switch to light theme" : "Switch to dark theme";
  return (
    <div className="row"><button type="button" className="btn ghost icon theme-toggle" onClick={toggle} aria-label={label} title={label} data-testid="theme-toggle">
      {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
    </button><button type="button" className="btn ghost theme-choice" onClick={() => apply("system")} aria-label="Use system theme">Auto</button></div>
  );
}
