"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { Hash, Bell, ShieldAlert, ChevronLeft, PenLine, Images, Clapperboard, MessageCircleQuestion, Trophy, CalendarPlus, BadgeCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { POST_TYPES } from "@/lib/constants";
import { LogoMark } from "./brand";
import { IconButton } from "./ui/core";
import { Modal } from "./ui/overlay";
import { AppearanceSync } from "./theme";
import { useBadges, useUser, LiveUpdates } from "./providers";
import { AccountBanner } from "./account-banner";
import { BackToTop } from "./effects";
import { Count, Dock, TopBar } from "./nav";
import { PlanetPill } from "./planet/pill";
import { CallProvider } from "./call/provider";
import { SearchProvider, HeaderSearchButton } from "./search";

export function AppShell({ children, notice }: { children: ReactNode; notice?: ReactNode }) {
  const me = useUser();
  const path = usePathname();
  const [creating, setCreating] = useState(false);

  const immersive = path === "/home/videos";
  const talking = /^\/(chats\/[^/]+|communities\/[^/]+\/c\/[^/]+)$/.test(path);
  // Screens that manage their own height (videos, chats, community channels).
  const fixed = immersive || path.startsWith("/chats") || /^\/communities\/[^/]+\/c\//.test(path);

  return (
    <CallProvider>
    <SearchProvider>
    <div className="min-h-dvh" data-conversation={talking || undefined}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-field focus:bg-fg focus:px-4 focus:py-2 focus:text-callout focus:font-semibold focus:text-bg">Skip to content</a>
      <LiveUpdates />
      <AppearanceSync />
      <PlanetPill />

      <TopBar onCreate={() => setCreating(true)} />
      <main id="main" className={cn("min-w-0", !fixed && "pb-[var(--dock)]")}>
        {notice}
        {!fixed && <AccountBanner />}
        {/* Only fades: a transform here would unpin every sticky element inside. */}
        <motion.div key={path} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}>
          {children}
        </motion.div>
      </main>
      {!talking && <Dock onCreate={() => setCreating(true)} immersive={immersive} />}
      {!fixed && <BackToTop />}

      <CreateSheet open={creating} onClose={() => setCreating(false)} isMinor={me.isMinor} />
    </div>
    </SearchProvider>
    </CallProvider>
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
  const row = ({ href, icon, title, text }: { href: string; icon: ReactNode; title: string; text: string }) => (
    <Link key={href} href={href} onClick={onClose} className="press group -mx-2.5 flex items-center gap-3.5 rounded-[18px] p-2.5 hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)]">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-[14px] bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] text-fg-2 shadow-[inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--card-hi)] transition-[color,background,transform] duration-200 group-hover:scale-105 group-hover:bg-accent-grad group-hover:text-on-accent group-hover:shadow-[var(--glow-accent)] [&_svg]:size-[21px]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold text-fg">{title}</span>
        <span className="block text-caption leading-snug text-fg-3">{text}</span>
      </span>
    </Link>
  );
  return (
    <Modal open={open} onClose={onClose} title="Create" size="lg">
      <div className="grid gap-x-6 sm:grid-cols-2">
        <section>
          <h3 className="pb-1 text-caption font-semibold text-fg-3">Post</h3>
          {posts.map(row)}
        </section>
        <section className="max-sm:mt-4">
          <h3 className="pb-1 text-caption font-semibold text-fg-3">Bring people together</h3>
          {groups.map(row)}
        </section>
      </div>
    </Modal>
  );
}

const WIDTHS = { sm: "max-w-2xl", md: "max-w-3xl", lg: "max-w-5xl", xl: "max-w-6xl" };
export type PageWidth = keyof typeof WIDTHS;

/** The page title: a sticky frosted bar on phones, a plain heading on larger screens. */
export function PageHeader({
  title,
  subtitle,
  back,
  actions,
  className,
  bell = false,
  width = "md",
  lead = false,
  kind,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  back?: string | boolean;
  actions?: ReactNode;
  className?: string;
  bell?: boolean;
  /** The same as the PageBody below it, so both share one left edge. */
  width?: PageWidth;
  /** The page opens with a PageLead: on large screens that is the visible title. */
  lead?: boolean;
  /** Detail pages that show their own big title: the bar only says what kind of page this is ("Club"), next to the way back. */
  kind?: string;
}) {
  const router = useRouter();
  const { badges } = useBadges();
  return (
    <header className={cn("page-bar glass sticky top-0 z-30 max-lg:border-b max-lg:border-line lg:bg-transparent lg:backdrop-blur-none", lead ? "lg:sr-only" : "lg:static", className)}>
      <div className={cn("mx-auto flex h-14 items-center gap-2 px-4 sm:px-6 lg:h-auto", kind ? "lg:pt-5 lg:pb-2" : "lg:pt-9 lg:pb-5", WIDTHS[width])}>
        {back && (
          <IconButton label="Back" className="-ml-2 lg:-ml-12" onClick={() => (typeof back === "string" ? router.push(back) : router.back())}>
            <ChevronLeft />
          </IconButton>
        )}
        <Link href="/home" className="mr-1 rounded-lg lg:hidden" aria-label="TOGETHER, go to Home" hidden={!!back}>
          <LogoMark className="size-7" />
        </Link>
        <div className="min-w-0 flex-1">
          {kind ? <p className="truncate text-title-3 font-bold lg:text-callout lg:font-semibold lg:text-fg-3">{kind}</p> : <h1 className={cn("truncate text-title-3 font-bold lg:font-extrabold lg:text-gradient lg:pb-1", back ? "lg:text-title-2" : "lg:text-title-1")}>{title}</h1>}
          {subtitle && <p className="truncate text-caption text-fg-3 max-lg:hidden lg:mt-1 lg:text-body">{subtitle}</p>}
        </div>
        <div className={cn("flex shrink-0 items-center gap-1", lead && "lg:hidden")}>
          {actions}
          <AdminShortcut />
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

export function PageBody({ children, className, width = "md" }: { children: ReactNode; className?: string; width?: PageWidth }) {
  return <div className={cn("page-body mx-auto w-full min-w-0 px-4 sm:px-6", WIDTHS[width], className)}>{children}</div>;
}

/** Phones mirror the desktop Admin destination. Authorization is repeated on the server. */
export function AdminShortcut() {
  const me = useUser();
  if (me.role !== "admin" || me.status !== "active") return null;
  return <Link href="/admin/access" aria-label="Admin" title="Admin" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-fg-2 transition-colors hover:bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] lg:hidden"><ShieldAlert className="size-5" /></Link>;
}
