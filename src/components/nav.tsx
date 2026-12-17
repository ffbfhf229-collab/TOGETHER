"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Bell, Bot, CalendarDays, CircleHelp, ChevronDown, ChevronRight, Compass, Download, Hash, House, LayoutDashboard, LogOut, Menu as MenuIcon, MessageCircle, MessageSquareHeart,
  Palette, Plus, Settings, ShieldAlert, ShieldCheck, ShoppingBag, Sparkles, Trophy, UserRound, Users,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { api } from "@/lib/client";
import type { Me } from "@/lib/types";
import { Logo } from "./brand";
import { CoinIcon, Coins } from "./coin";
import { useInstall } from "./install";
import { useBadges, useUser, type Badges } from "./providers";
import { clearRecentSearches, NavSearchButton } from "./search";
import { ThemeSwitcher } from "./theme";
import { Avatar, Tooltip, buttonStyles } from "./ui/core";
import { Menu, Modal } from "./ui/overlay";

/* ─── Where everything is. The top bar, the phone dock and the phone menu all read this. ─── */

type Place = { href: string; label: string; text: string; icon: ReactNode; badge?: keyof Badges; match?: (path: string) => boolean };

const under = (path: string, ...roots: string[]) => roots.some((r) => path === r || path.startsWith(r + "/"));

const HOME: Place = { href: "/home", label: "Home", text: "Posts from people and groups you follow", icon: <House />, match: (p) => under(p, "/home", "/post") };
const DISCOVER: Place = { href: "/discover", label: "Discover", text: "People and things to do near you", icon: <Compass /> };
const MESSAGES: Place = { href: "/chats", label: "Messages", text: "Chats, groups and calls", icon: <MessageCircle />, badge: "messages" };
const SHOP: Place = { href: "/shop", label: "Shop", text: "Banners, frames, Coins and quests", icon: <ShoppingBag /> };
const FEEDBACK: Place = { href: "/feedback", label: "Feedback", text: "Report a bug or suggest an idea", icon: <MessageSquareHeart /> };
const NOTIFICATIONS: Place = { href: "/notifications", label: "Notifications", text: "What happened while you were away", icon: <Bell />, badge: "notifications" };

const EXPLORE: { title: string; places: Place[] }[] = [
  {
    title: "People",
    places: [
      { href: "/friends", label: "Friends", text: "Suggestions, requests and your list", icon: <Users />, badge: "friendRequests" },
      { href: "/activities", label: "Activities", text: "Find teammates and people to go with", icon: <Trophy /> },
      { href: "/questions", label: "Questions", text: "Ask, answer and find what was already solved", icon: <CircleHelp /> },
    ],
  },
  {
    title: "Groups",
    places: [
      { href: "/clubs", label: "Clubs", text: "Verified local clubs and schools", icon: <ShieldCheck /> },
      { href: "/communities", label: "Communities", text: "Channels and voice rooms by interest", icon: <Hash /> },
      { href: "/events", label: "Events", text: "What's on this week, at real places", icon: <CalendarDays /> },
    ],
  },
  {
    title: "Your tools",
    places: [
      { href: "/assistant", label: "TOGETHER AI", text: "Help with plans, posts and settings", icon: <Bot /> },
      { href: "/dashboard", label: "Dashboard", text: "How your posts and groups are doing", icon: <LayoutDashboard /> },
      { href: "/premium", label: "Premium", text: "Free, Premium and Club plans", icon: <Sparkles /> },
    ],
  },
];
const EXPLORE_ROOTS = EXPLORE.flatMap((c) => c.places.map((p) => p.href));

const isActive = (place: Place, path: string) => (place.match ? place.match(path) : under(path, place.href));
const isAdmin = (me: Me) => me.role === "admin" && me.status === "active";
const isStaff = (me: Me) => me.role === "admin" || me.role === "moderator";

function useSignOut() {
  const router = useRouter();
  return async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => null);
    clearRecentSearches();
    router.replace("/login");
    router.refresh();
  };
}

export function Count({ n, className }: { n?: number; className?: string }) {
  if (!n) return null;
  return (
    <span className={cn("tabular min-w-[18px] rounded-full bg-accent-grad px-1.5 text-center text-[11px] leading-[18px] font-semibold text-on-accent shadow-[0_0_0_2px_var(--bg),0_4px_12px_-4px_var(--accent-fill)] animate-pop", className)}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** A pill of light that glides to the place you are in. */
function Pill({ id }: { id: string }) {
  return (
    <motion.span aria-hidden layoutId={id} transition={{ type: "spring", stiffness: 420, damping: 36, mass: 0.9 }} className="nav-pill">
      <span className="nav-glow" />
    </motion.span>
  );
}

/* ─── Desktop: the floating glass bar ────────────────────────────────────── */

const roundLink = "relative inline-flex size-10 items-center justify-center rounded-full text-fg-2 transition-[background-color,color,transform] hover:bg-[color-mix(in_srgb,var(--fg)_8%,transparent)] hover:text-fg active:scale-90 aria-[current=page]:text-fg aria-[current=page]:bg-[color-mix(in_srgb,var(--fg)_9%,transparent)]";

export function TopBar({ onCreate }: { onCreate: () => void }) {
  const me = useUser();
  const path = usePathname();
  const { badges } = useBadges();
  return (
    <motion.header layoutRoot className="pointer-events-none sticky top-0 z-50 hidden h-[var(--top)] px-5 pt-3 lg:block">
      <div className="glass-panel pointer-events-auto mx-auto flex h-16 max-w-[1320px] items-center gap-4 rounded-full pr-2.5 pl-6 xl:gap-6">
        <Link href="/home" aria-label="TOGETHER, go to Home" className="press shrink-0 rounded-lg"><Logo size="sm" /></Link>
        <nav aria-label="Main" className="flex h-full flex-1 items-center gap-1">
          {[HOME, DISCOVER, MESSAGES].map((p) => <TopLink key={p.href} place={p} active={isActive(p, path)} count={p.badge && badges[p.badge]} />)}
          <MegaMenu path={path} badges={badges} />
          {[SHOP, FEEDBACK].map((p) => <TopLink key={p.href} place={p} active={isActive(p, path)} />)}
        </nav>
        <div className="flex shrink-0 items-center gap-1.5">
          <NavSearchButton />
          <Tooltip label="Your Coins" side="bottom">
            <Link href="/shop?tab=coins" className="flex h-10 items-center rounded-full px-2.5 text-callout transition-colors hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)]">
              <Coins amount={badges.coins} iconClassName="size-5" />
            </Link>
          </Tooltip>
          {isAdmin(me) && (
            <Tooltip label="Admin" side="bottom">
              <Link href="/admin/access" aria-label="Admin" className={roundLink}><ShieldAlert className="size-5" /></Link>
            </Tooltip>
          )}
          <Tooltip label="Notifications" side="bottom">
            <Link
              href="/notifications"
              aria-label={badges.notifications ? `Notifications, ${badges.notifications} new` : "Notifications"}
              aria-current={isActive(NOTIFICATIONS, path) ? "page" : undefined}
              className={roundLink}
            >
              <Bell className="size-5" />
              <Count n={badges.notifications} className="absolute top-0.5 right-0" />
            </Link>
          </Tooltip>
          <button type="button" data-magnetic onClick={onCreate} aria-label="Create" aria-haspopup="dialog" className={cn(buttonStyles({ variant: "accent" }), "mx-1 h-11 rounded-full px-0 max-xl:w-11 xl:pr-5 xl:pl-4")}>
            <Plus />
            <span className="max-xl:hidden">Create</span>
          </button>
          <AccountMenu />
        </div>
      </div>
    </motion.header>
  );
}

const topLink = "relative isolate flex h-10 items-center gap-2 rounded-full px-3 text-callout 2xl:px-3.5 font-semibold transition-colors duration-200 [&_svg]:size-[18px] [&_svg]:transition-colors max-2xl:[&>svg:first-of-type]:hidden";

function TopLink({ place, active, count }: { place: Place; active: boolean; count?: number }) {
  return (
    <Link href={place.href} aria-current={active ? "page" : undefined} className={cn(topLink, active ? "text-fg [&>svg]:text-accent" : "text-fg-2 hover:text-fg hover:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)]")}>
      {active && <Pill id="top-pill" />}
      {place.icon}
      {place.label}
      <Count n={count} />
    </Link>
  );
}

/** Opens on click and, with a mouse, on a short hover. Escape or leaving it closes it again. */
function MegaMenu({ path, badges }: { path: string; badges: Badges }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();
  const active = under(path, ...EXPLORE_ROOTS);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const soon = (next: boolean, wait: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), wait);
  };
  return (
    <div
      ref={root}
      className="relative"
      onPointerEnter={(e) => e.pointerType === "mouse" && soon(true, 110)}
      onPointerLeave={(e) => e.pointerType === "mouse" && soon(false, 220)}
      onBlur={(e) => { if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setOpen(false); }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => {
          clearTimeout(timer.current);
          // A mouse has usually opened it by hovering already: a click then keeps it open.
          const hovered = (e.nativeEvent as PointerEvent).pointerType === "mouse";
          setOpen((o) => hovered || !o);
        }}
        className={cn(topLink, active || open ? "text-fg" : "text-fg-2 hover:text-fg hover:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)]")}
      >
        {active && <Pill id="top-pill" />}
        <Sparkles className={cn(active && "text-accent")} />
        Explore
        <Count n={badges.friendRequests} />
        <ChevronDown className={cn("size-4 transition-transform duration-200", open && "rotate-180")} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id={id}
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.99, transition: { duration: 0.12 } }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            style={{ transformOrigin: "top center" }}
            className="glass-panel absolute top-full -left-40 mt-4 grid w-[800px] grid-cols-3 gap-x-2 rounded-[26px] p-4"
          >
            {EXPLORE.map((column) => (
              <div key={column.title}>
                <p className="px-2.5 pt-1 pb-1.5 text-caption font-semibold text-fg-3">{column.title}</p>
                {column.places.map((p) => (
                  <Link
                    key={p.href}
                    href={p.href}
                    aria-current={isActive(p, path) ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className="group flex gap-3 rounded-[16px] p-2.5 transition-colors hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] aria-[current=page]:bg-accent-soft"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] text-fg-2 shadow-[inset_0_0_0_1px_var(--line)] transition-[color,background-color,transform] duration-200 group-hover:scale-105 group-hover:bg-accent-soft group-hover:text-accent group-aria-[current=page]:text-accent [&_svg]:size-5">{p.icon}</span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 text-callout font-semibold">{p.label}<Count n={p.badge && badges[p.badge]} /></span>
                      <span className="block text-caption leading-snug text-fg-3">{p.text}</span>
                    </span>
                  </Link>
                ))}
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const planName = (plan: Me["plan"]) => (plan === "free" ? "Free plan" : "Premium member");

function AccountMenu() {
  const me = useUser();
  const router = useRouter();
  const signOut = useSignOut();
  const { standalone } = useInstall();
  const go = (href: string) => () => router.push(href);
  return (
    <Menu
      label="Account"
      trigger={(p) => (
        <button {...p} type="button" aria-label={`Account: ${me.nickname}`} className="press rounded-full p-0.5">
          <Avatar src={me.avatarUrl} name={me.nickname} size={36} userId={me.id} />
        </button>
      )}
      header={
        <div className="px-2.5 pt-1.5 pb-2.5">
          <p className="truncate text-callout font-semibold">{me.displayName || me.nickname}</p>
          <p className="truncate text-caption text-fg-3">{planName(me.plan)}</p>
        </div>
      }
      items={[
        { label: "View profile", icon: <UserRound />, onSelect: go(`/u/${me.nickname}`) },
        { label: "Customize", icon: <Palette />, onSelect: go("/profile/customize") },
        { label: "Settings", icon: <Settings />, onSelect: go("/settings") },
        { label: "Trust & Safety", icon: <ShieldCheck />, onSelect: go("/safety") },
        { label: "Moderation", icon: <ShieldAlert />, onSelect: go("/admin"), hidden: !isStaff(me) },
        { label: "Get the app", icon: <Download />, onSelect: go("/download"), hidden: standalone },
        { label: "Sign out", icon: <LogOut />, onSelect: signOut, danger: true },
      ]}
      footer={<ThemeSwitcher className="mt-1.5 w-full" />}
    />
  );
}

/* ─── Phones and tablets: the dock and the menu behind it ────────────────── */

export function Dock({ onCreate, immersive }: { onCreate: () => void; immersive: boolean }) {
  const path = usePathname();
  const { badges } = useBadges();
  const [menu, setMenu] = useState(false);
  const elsewhere = ![HOME, DISCOVER, MESSAGES].some((p) => isActive(p, path));
  return (
    <>
      <motion.nav
        layoutRoot
        aria-label="Main"
        className="pointer-events-none fixed inset-x-3 bottom-[calc(10px+env(safe-area-inset-bottom))] z-50 lg:hidden"
      >
        <div className={cn("glass-panel pointer-events-auto mx-auto grid h-16 max-w-md grid-cols-5 items-center rounded-[28px] px-1.5", immersive && "glass-dark")}>
          <DockLink place={HOME} active={isActive(HOME, path)} immersive={immersive} />
          <DockLink place={DISCOVER} active={isActive(DISCOVER, path)} immersive={immersive} />
          <span className="flex items-center justify-center">
            <button type="button" aria-label="Create" aria-haspopup="dialog" onClick={onCreate} className="flex size-12 items-center justify-center rounded-full bg-accent-grad text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.25),var(--glow-accent)] transition-transform duration-200 ease-[var(--ease-gentle)] active:scale-90">
              <Plus className="size-6" />
            </button>
          </span>
          <DockLink place={MESSAGES} active={isActive(MESSAGES, path)} immersive={immersive} count={badges.messages} />
          <button type="button" aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu(true)} className={dockItem(elsewhere, immersive)}>
            {elsewhere && <Pill id="dock-pill" />}
            <span className="relative">
              <MenuIcon />
              <Count n={badges.friendRequests + badges.notifications} className="absolute -top-1.5 -right-3" />
            </span>
            Menu
          </button>
        </div>
      </motion.nav>
      <MenuSheet open={menu} onClose={() => setMenu(false)} path={path} badges={badges} />
    </>
  );
}

const dockItem = (active: boolean, immersive: boolean) => cn(
  "relative isolate mx-0.5 flex h-[52px] flex-col items-center justify-center gap-0.5 rounded-[22px] text-[10.5px] font-semibold transition-[color,transform] duration-200 active:scale-[0.92] [&_svg]:size-[22px] [&_svg]:transition-transform [&_svg]:duration-300",
  immersive ? (active ? "text-white" : "text-white/70") : active ? "text-fg [&_svg]:-translate-y-px [&_svg]:text-accent" : "text-fg-3",
);

function DockLink({ place, active, immersive, count }: { place: Place; active: boolean; immersive: boolean; count?: number }) {
  return (
    <Link href={place.href} aria-current={active ? "page" : undefined} className={dockItem(active, immersive)}>
      {active && <Pill id="dock-pill" />}
      <span className="relative">
        {place.icon}
        <Count n={count} className="absolute -top-1.5 -right-3" />
      </span>
      {place.label}
    </Link>
  );
}

function MenuSheet({ open, onClose, path, badges }: { open: boolean; onClose: () => void; path: string; badges: Badges }) {
  const me = useUser();
  const signOut = useSignOut();
  const { standalone } = useInstall();
  const account: Place[] = [
    { href: "/profile/customize", label: "Customize", text: "", icon: <Palette /> },
    { href: "/settings", label: "Settings", text: "", icon: <Settings /> },
    { href: "/safety", label: "Trust & Safety", text: "", icon: <ShieldCheck /> },
    ...(isAdmin(me) ? [{ href: "/admin/access", label: "Admin console", text: "", icon: <ShieldAlert />, match: (p: string) => p === "/admin/access" }] : []),
    ...(isStaff(me) ? [{ href: "/admin", label: "Moderation", text: "", icon: <ShieldAlert />, match: (p: string) => under(p, "/admin") && p !== "/admin/access" }] : []),
    ...(standalone ? [] : [{ href: "/download", label: "Get the app", text: "", icon: <Download /> }]),
  ];
  const groups = [{ title: "TOGETHER", places: [SHOP, FEEDBACK, NOTIFICATIONS] }, ...EXPLORE, { title: "Account", places: account }];
  return (
    <Modal open={open} onClose={onClose} title="Menu" size="lg">
      <Link href={`/u/${me.nickname}`} onClick={onClose} className="press flex min-w-0 items-center gap-3 rounded-[20px] bg-[radial-gradient(120%_160%_at_0%_0%,var(--accent-soft),transparent_60%)] p-3.5 shadow-[inset_0_0_0_1px_var(--card-edge),inset_0_1px_0_var(--card-hi)]">
        <Avatar src={me.avatarUrl} name={me.nickname} size={48} userId={me.id} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold">{me.displayName || me.nickname}</span>
          <span className="block truncate text-caption text-fg-3">View profile · {planName(me.plan)}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-fg-3" />
      </Link>
      <Link href="/shop?tab=coins" onClick={onClose} className="press mt-2.5 flex h-12 items-center gap-2.5 rounded-[16px] bg-[linear-gradient(100deg,color-mix(in_srgb,var(--coin)_16%,transparent),transparent_70%)] px-3.5 text-callout font-semibold shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--coin)_24%,transparent)]">
        <CoinIcon className="size-5" />
        <span className="flex-1">Coins</span>
        <span className="tabular">{new Intl.NumberFormat("en").format(badges.coins)}</span>
      </Link>
      {groups.map((g) => (
        <section key={g.title} aria-label={g.title} className="mt-5">
          <h3 className="pb-1 text-caption font-semibold text-fg-3">{g.title}</h3>
          <ul className="grid grid-cols-2 gap-x-3">
            {g.places.map((p) => (
              <li key={p.href}>
                <Link
                  href={p.href}
                  onClick={onClose}
                  aria-current={isActive(p, path) ? "page" : undefined}
                  className="press group -mx-1 flex h-12 items-center gap-3 rounded-[14px] px-1 text-body font-medium hover:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] aria-[current=page]:font-semibold aria-[current=page]:text-accent [&_svg]:size-[19px]"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] text-fg-2 shadow-[inset_0_0_0_1px_var(--line)] group-aria-[current=page]:bg-accent-soft group-aria-[current=page]:text-accent">{p.icon}</span>
                  <span className="truncate">{p.label}</span>
                  <Count n={p.badge && badges[p.badge]} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <ThemeSwitcher className="mt-5 w-full" />
      <button type="button" onClick={signOut} className="press mt-2 flex h-12 w-full items-center gap-3 text-body font-medium text-danger"><LogOut className="size-[21px]" /> Sign out</button>
    </Modal>
  );
}
