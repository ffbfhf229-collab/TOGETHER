"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "motion/react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { LayoutDashboard,
  House, Compass, Users, ShieldCheck, CalendarDays, Hash, MessageCircle, Bell, Sparkles, Settings, ShieldAlert, Plus, LogOut, UserRound, ChevronLeft,
  PanelLeftClose, PanelLeftOpen, PenLine, Images, Clapperboard, MessageCircleQuestion, Trophy, CalendarPlus, BadgeCheck, ArrowUpRight,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { api } from "@/lib/client";
import { POST_TYPES } from "@/lib/constants";
import { Logo, LogoMark } from "./brand";
import { Avatar, IconButton, PlanBadge, Tooltip } from "./ui/core";
import { Menu, Modal } from "./ui/overlay";
import { ThemeSwitcher, AppearanceSync } from "./theme";
import { useBadges, useUser, LiveUpdates } from "./providers";
import { AccountBanner } from "./account-banner";
import { PlanetPill } from "./planet/pill";
import { CallProvider } from "./call/provider";
import { DownloadAppLink } from "./install";
import { SearchProvider, SidebarSearchButton, HeaderSearchButton, clearRecentSearches } from "./search";

type NavItem = { href: string; label: string; icon: ReactNode; badge?: number; match?: (p: string) => boolean };

function Count({ n, className }: { n?: number; className?: string }) {
  if (!n) return null;
  return (
    <span className={cn("tabular min-w-[18px] rounded-full bg-accent px-1.5 text-center text-[11px] leading-[18px] font-semibold text-white", className)}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

const under = (p: string, ...roots: string[]) => roots.some((r) => p === r || p.startsWith(r + "/"));

// ─── Sidebar state (per device; applied before paint by app/layout.tsx) ────
const SIDEBAR_EVENT = "tg-sidebar-change";
const readCollapsed = () => document.documentElement.dataset.sidebar === "collapsed";
function subscribeSidebar(cb: () => void) {
  window.addEventListener(SIDEBAR_EVENT, cb);
  return () => window.removeEventListener(SIDEBAR_EVENT, cb);
}
function setCollapsed(collapsed: boolean) {
  localStorage.setItem("tg-sidebar", collapsed ? "collapsed" : "expanded");
  if (collapsed) document.documentElement.dataset.sidebar = "collapsed";
  else delete document.documentElement.dataset.sidebar;
  window.dispatchEvent(new Event(SIDEBAR_EVENT));
}

export function AppShell({ children }: { children: ReactNode }) {
  const me = useUser();
  const path = usePathname();
  const router = useRouter();
  const { badges } = useBadges();
  const collapsed = useSyncExternalStore(subscribeSidebar, readCollapsed, () => false);
  const [creating, setCreating] = useState(false);
  const staff = me.role === "admin" || me.role === "moderator";
  const profileHref = `/u/${me.nickname}`;

  // The main destinations, in this order everywhere.
  const home: NavItem = { href: "/home", label: "Home", icon: <House />, match: (p) => under(p, "/home", "/post") };
  const messages: NavItem = { href: "/chats", label: "Messages", icon: <MessageCircle />, badge: badges.messages };
  const profile: NavItem = { href: profileHref, label: "Profile", icon: <UserRound />, match: (p) => p === profileHref || under(p, "/profile") };
  const primary: NavItem[] = [
    home,
    { href: "/discover", label: "Discover", icon: <Compass /> },
    { href: "/friends", label: "Friends", icon: <Users />, badge: badges.friendRequests },
    { href: "/activities", label: "Activities", icon: <Trophy /> },
    { href: "/clubs", label: "Clubs", icon: <ShieldCheck /> },
    { href: "/communities", label: "Communities", icon: <Hash /> },
    messages,
    profile,
  ];
  const explore: NavItem[] = [
    { href: "/events", label: "Events", icon: <CalendarDays /> },
    { href: "/notifications", label: "Notifications", icon: <Bell />, badge: badges.notifications },
    { href: "/dashboard", label: "Dashboard", icon: <LayoutDashboard /> },
    { href: "/premium", label: "Premium", icon: <Sparkles /> },
    ...(staff ? [{ href: "/admin", label: "Admin", icon: <ShieldAlert /> }] : []),
  ];
  // The phone dock has five slots: Home · Discover · Create · Messages · Profile. Discover is the
  // way into Friends, Activities, Clubs, Communities and Events there, so it lights up for them.
  const dock: NavItem[] = [
    home,
    { href: "/discover", label: "Discover", icon: <Compass />, badge: badges.friendRequests, match: (p) => under(p, "/discover", "/friends", "/activities", "/clubs", "/communities", "/events") },
    messages,
    { ...profile, match: (p) => p === profileHref || under(p, "/profile", "/settings", "/premium") },
  ];
  const active = (it: NavItem) => (it.match ? it.match(path) : under(path, it.href));

  const signOut = async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => null);
    clearRecentSearches();
    router.replace("/login");
    router.refresh();
  };

  const immersive = path === "/home/videos";
  // Screens that manage their own height (videos, chats, community channels).
  const fixed = immersive || path.startsWith("/chats") || /^\/communities\/[^/]+\/c\//.test(path);

  return (
    <CallProvider>
    <SearchProvider>
    <div className="min-h-dvh">
      <div aria-hidden className="ambient" />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-xl focus:bg-surface focus:px-4 focus:py-2 focus:text-callout focus:font-semibold">Skip to content</a>
      <LiveUpdates />
      <AppearanceSync />
      <PlanetPill />

      {/* Desktop sidebar: full (248 px) or a 72 px rail */}
      <aside
        aria-label="Sidebar"
        className="glass-panel fixed top-3 bottom-3 left-3 z-40 hidden w-[var(--nav-w)] flex-col overflow-hidden rounded-[var(--radius-panel)] py-4 whitespace-nowrap transition-[width] duration-300 ease-[var(--ease-out-expo)] lg:flex"
      >
        <div className="flex h-10 shrink-0 items-center justify-between pr-2 pl-4 collapsed:justify-center collapsed:p-0">
          <Link href="/home" aria-label="TOGETHER, go to Home" className="rounded-lg">
            <Logo size="sm" className="collapsed:hidden" />
            <LogoMark className="hidden size-7 collapsed:block" />
          </Link>
          <IconButton label="Collapse sidebar" tooltipSide="right" className="size-8 collapsed:hidden [&_svg]:size-[18px]" onClick={() => setCollapsed(true)}>
            <PanelLeftClose />
          </IconButton>
        </div>
        <div className="mt-3 px-3 collapsed:px-0">
          <div className="collapsed:hidden"><SidebarSearchButton /></div>
          <div className="hidden justify-center collapsed:flex">
            <IconButton label="Expand sidebar" tooltipSide="right" onClick={() => setCollapsed(false)}><PanelLeftOpen /></IconButton>
          </div>
        </div>

        <nav aria-label="Main" className="mt-1 flex flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto px-3 scrollbar-none collapsed:items-center collapsed:px-0">
          <div className="hidden pb-1 collapsed:block"><SidebarSearchIcon /></div>
          {primary.map((it) => (
            <SideLink key={it.href} item={it} active={active(it)} collapsed={collapsed} />
          ))}
          <div className="my-4 shrink-0 collapsed:my-3">
            <Tooltip label="Create" side="right" disabled={!collapsed}>
              <button
                type="button"
                onClick={() => setCreating(true)}
                aria-haspopup="dialog"
                className="bg-accent-gradient press flex h-11 w-full items-center justify-center gap-2 rounded-[13px] text-callout font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_1px_2px_rgba(0,0,0,0.3)] hover:brightness-[1.08] collapsed:w-11"
              >
                <Plus className="size-5" strokeWidth={2.4} />
                <span className="collapsed:sr-only">Create</span>
              </button>
            </Tooltip>
          </div>
          <p className="text-overline-label px-3 pb-1.5 collapsed:hidden">More</p>
          <div aria-hidden className="mx-auto mb-2 hidden h-px w-8 bg-line collapsed:block" />
          {explore.map((it) => (
            <SideLink key={it.href} item={it} active={active(it)} collapsed={collapsed} small />
          ))}
        </nav>

        <div className="mt-3 shrink-0 space-y-2 border-t border-line px-3 pt-3 collapsed:px-0">
          <div className="collapsed:hidden"><DownloadAppLink /></div>
          <div className="hidden justify-center collapsed:flex">
            <Tooltip label="Get the app" side="right"><DownloadAppLink compact /></Tooltip>
          </div>
          <ThemeSwitcher className="w-full collapsed:hidden" />
          <Menu
            align="start"
            side="top"
            label="Account"
            className="w-full collapsed:flex collapsed:justify-center"
            trigger={(p) => (
              <button {...p} type="button" aria-label={`Account: ${me.nickname}`} className="press flex w-full items-center gap-3 rounded-[14px] p-1.5 text-left hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] collapsed:w-auto">
                <Avatar src={me.avatarUrl} name={me.nickname} size={34} />
                <span className="min-w-0 flex-1 collapsed:hidden">
                  <span className="flex items-center gap-1 truncate text-callout font-semibold">{me.nickname}<PlanBadge plan={me.plan} /></span>
                  <span className="block truncate text-micro text-fg-3">{me.plan === "free" ? "Free plan" : me.plan === "plus" ? "Plus" : "Master"}</span>
                </span>
              </button>
            )}
            items={[
              { label: "View profile", icon: <UserRound />, onSelect: () => router.push(profileHref) },
              { label: "Settings", icon: <Settings />, onSelect: () => router.push("/settings") },
              { label: "Sign out", icon: <LogOut />, onSelect: signOut, danger: true },
            ]}
          />
        </div>
      </aside>

      <main id="main" className={cn("lg:pl-[calc(var(--nav-w)+24px)]", !fixed && "pb-32 lg:pb-12")}>
        {!fixed && <AccountBanner />}
        <motion.div key={path} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}>
          {children}
        </motion.div>
      </main>

      {/* Phone / tablet dock: Home · Discover · Create · Messages · Profile */}
      <nav aria-label="Main" className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 pb-[max(10px,env(safe-area-inset-bottom))] lg:hidden">
        <div className={cn("glass-panel pointer-events-auto mx-auto grid h-[62px] max-w-md grid-cols-5 items-center rounded-[22px] px-1", immersive && "glass-dark")}>
          {dock.slice(0, 2).map((it) => <BottomLink key={it.href} item={it} active={active(it)} immersive={immersive} />)}
          <div className="flex justify-center">
            <button
              type="button"
              aria-label="Create"
              aria-haspopup="dialog"
              onClick={() => setCreating(true)}
              className="bg-accent-gradient flex h-11 w-12 items-center justify-center rounded-[15px] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.26),0_6px_18px_-8px_var(--accent-glow)] transition-transform duration-150 active:scale-90"
            >
              <Plus className="size-6" strokeWidth={2.5} />
            </button>
          </div>
          {dock.slice(2).map((it) => <BottomLink key={it.href} item={it} active={active(it)} immersive={immersive} />)}
        </div>
      </nav>

      <CreateSheet open={creating} onClose={() => setCreating(false)} isMinor={me.isMinor} />
    </div>
    </SearchProvider>
    </CallProvider>
  );
}

/** Search in the collapsed rail: an icon that opens the same search. */
function SidebarSearchIcon() {
  return (
    <span className="flex justify-center">
      <HeaderSearchButton className="lg:inline-flex" />
    </span>
  );
}

function SideLink({ item, active, small, collapsed }: { item: NavItem; active: boolean; small?: boolean; collapsed: boolean }) {
  return (
    <Tooltip label={item.badge ? `${item.label} · ${item.badge > 99 ? "99+" : item.badge} new` : item.label} side="right" disabled={!collapsed}>
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative flex shrink-0 items-center gap-3 rounded-[12px] px-3 font-medium transition-colors duration-150 [&_svg]:size-5",
          small ? "h-9 text-callout" : "h-10 text-[0.9375rem]",
          "collapsed:size-11 collapsed:justify-center collapsed:px-0",
          active ? "text-fg" : "text-fg-2 hover:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] hover:text-fg",
        )}
      >
        {active && (
          <motion.span
            layoutId="side-active"
            transition={{ type: "spring", stiffness: 520, damping: 42 }}
            className="absolute inset-0 rounded-[12px] bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] shadow-[inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--highlight)]"
          >
            <span className="bg-accent-gradient absolute top-1/2 left-0 h-4 w-[3px] -translate-y-1/2 rounded-r-full collapsed:hidden" />
          </motion.span>
        )}
        <span className={cn("relative transition-colors", active && "text-accent")}>
          {item.icon}
          {!!item.badge && <span aria-hidden className="absolute -top-0.5 -right-0.5 hidden size-2 rounded-full bg-accent ring-2 ring-[var(--glass-bg-strong)] collapsed:block" />}
        </span>
        <span className="relative flex-1 collapsed:sr-only">{item.label}</span>
        <Count n={item.badge} className="relative collapsed:hidden" />
      </Link>
    </Tooltip>
  );
}

function BottomLink({ item, active, immersive }: { item: NavItem; active: boolean; immersive: boolean }) {
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} className="relative flex h-full flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold tracking-[-0.005em] [&_svg]:size-[22px]">
      {active && (
        <motion.span
          layoutId="dock-active"
          transition={{ type: "spring", stiffness: 520, damping: 40 }}
          className={cn("absolute inset-x-1 inset-y-1.5 rounded-[16px]", immersive ? "bg-white/12" : "bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] shadow-[inset_0_1px_0_var(--highlight)]")}
        />
      )}
      <span className={cn("relative transition-colors duration-150", active ? (immersive ? "text-white" : "text-accent") : immersive ? "text-white/65" : "text-fg-3")}>
        {item.icon}
        <Count n={item.badge} className="absolute -top-1.5 -right-2.5" />
      </span>
      <span className={cn("relative", active ? (immersive ? "text-white" : "text-fg") : immersive ? "text-white/65" : "text-fg-3")}>{item.label}</span>
    </Link>
  );
}

/** Everything a member can start, each opening its real flow. */
function CreateSheet({ open, onClose, isMinor }: { open: boolean; onClose: () => void; isMinor: boolean }) {
  const posts = [
    { href: "/create?type=text", icon: <PenLine />, title: POST_TYPES.text.label, text: POST_TYPES.text.description },
    { href: "/create?type=photo", icon: <Images />, title: POST_TYPES.photo.label, text: POST_TYPES.photo.description },
    { href: "/create?type=video", icon: <Clapperboard />, title: POST_TYPES.video.label, text: POST_TYPES.video.description },
    { href: "/create?type=question", icon: <MessageCircleQuestion />, title: POST_TYPES.question.label, text: POST_TYPES.question.description },
    { href: "/create?type=teammates", icon: <Trophy />, title: POST_TYPES.teammates.label, text: POST_TYPES.teammates.description },
  ];
  const groups = [
    { href: "/events/new", icon: <CalendarPlus />, title: "Event", text: "For a club or community you run" },
    { href: "/communities/new", icon: <Hash />, title: "Community", text: "Channels, voice rooms and events" },
    ...(isMinor ? [] : [{ href: "/clubs/apply", icon: <BadgeCheck />, title: "Register a club", text: "Checked by our team before it goes public" }]),
  ];
  const Tile = ({ href, icon, title, text }: { href: string; icon: ReactNode; title: string; text: string }) => (
    <Link
      href={href}
      onClick={onClose}
      className="press group flex items-start gap-3 rounded-[14px] p-2.5 hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)]"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-surface-2 text-fg-2 shadow-[inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--highlight)] transition-colors group-hover:text-accent [&_svg]:size-5">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-callout font-semibold text-fg">{title}</span>
        <span className="block text-caption leading-snug text-fg-3">{text}</span>
      </span>
      <ArrowUpRight className="mt-1 size-4 shrink-0 text-fg-3 opacity-0 transition-opacity group-hover:opacity-100" />
    </Link>
  );
  return (
    <Modal open={open} onClose={onClose} title="Create" description="Share something, or start something with others." size="lg">
      <p className="text-overline-label mt-2 mb-1 px-2.5">Post</p>
      <div className="grid gap-0.5 sm:grid-cols-2">{posts.map((p) => <Tile key={p.href} {...p} />)}</div>
      <p className="text-overline-label mt-4 mb-1 px-2.5">Bring people together</p>
      <div className="grid gap-0.5 sm:grid-cols-2">{groups.map((g) => <Tile key={g.href} {...g} />)}</div>
    </Modal>
  );
}

/** Sticky page header with optional back button and actions. */
export function PageHeader({
  title,
  subtitle,
  back,
  actions,
  className,
  bell = false,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: string | boolean;
  actions?: ReactNode;
  className?: string;
  bell?: boolean;
}) {
  const router = useRouter();
  const { badges } = useBadges();
  return (
    <header className={cn("glass sticky top-0 z-30 border-b border-[var(--glass-edge)]", className)}>
      <div className="mx-auto flex h-[60px] max-w-5xl items-center gap-2 px-4 sm:px-6 lg:h-16">
        {back && (
          <IconButton label="Back" className="-ml-2" onClick={() => (typeof back === "string" ? router.push(back) : router.back())}>
            <ChevronLeft />
          </IconButton>
        )}
        <Link href="/home" className="mr-1 rounded-lg lg:hidden" aria-label="TOGETHER, go to Home" hidden={!!back}>
          <LogoMark className="size-7" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-title-3 font-semibold lg:text-title-2">{title}</h1>
          {subtitle && <p className="truncate text-caption text-fg-3">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-1">
          {actions}
          {!back && <HeaderSearchButton />}
          {bell && (
            <Link href="/notifications" aria-label={badges.notifications ? `Notifications, ${badges.notifications} new` : "Notifications"} className="relative inline-flex size-10 items-center justify-center rounded-full text-fg-2 hover:bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] lg:hidden">
              <Bell className="size-5" />
              <Count n={badges.notifications} className="absolute top-1 right-0.5" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

export function PageBody({ children, className, width = "md" }: { children: ReactNode; className?: string; width?: "sm" | "md" | "lg" | "xl" }) {
  const w = { sm: "max-w-xl", md: "max-w-3xl", lg: "max-w-5xl", xl: "max-w-6xl" }[width];
  return <div className={cn("mx-auto w-full px-4 py-6 sm:px-6", w, className)}>{children}</div>;
}
