"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import useSWR from "swr";
import {
  ArrowDownUp, Search, X, Clock, MapPin, ShieldCheck, Users, FileText, Clapperboard, CalendarDays, ArrowUpRight, Heart, MessageCircle, Play, Sparkles, Trophy, Hash, Lock,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { compact, timeAgo } from "@/lib/format";
import { SEARCH_SCOPES, type SearchScope } from "@/lib/constants";
import type { ClubSummary, CommunitySummary, EventItem, Interest, Post, SearchPerson, SearchResults } from "@/lib/types";
import { Avatar, Chip, InterestIcon, InterestPill, Skeleton, Spinner } from "./ui/core";
import { useUser } from "./providers";
import { SponsoredCard, useAds } from "@/components/ads";

/* ─── Opening search from anywhere ────────────────────────────────────────── */

type SearchCtx = { open: (q?: string) => void };
const Ctx = createContext<SearchCtx>({ open: () => {} });
export const useSearch = () => useContext(Ctx);

const isEditable = (el: Element | null) =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);

/** Global search, opened with ⌘K / Ctrl K, "/" or the search buttons. */
export function SearchProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ open: boolean; q: string }>({ open: false, q: "" });
  const open = useCallback((q = "") => setState({ open: true, q }), []);
  const close = useCallback(() => setState((s) => ({ ...s, open: false })), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setState((s) => ({ open: !s.open, q: "" }));
      } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditable(document.activeElement)) {
        e.preventDefault();
        setState({ open: true, q: "" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const value = useMemo(() => ({ open }), [open]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <SearchDialog open={state.open} initialQuery={state.q} onClose={close} />
    </Ctx.Provider>
  );
}

/** Search in the desktop top bar: a field look-alike, an icon when space is short. */
export function NavSearchButton() {
  const { open } = useSearch();
  const mac = useSyncExternalStore(noopSubscribe, () => /Mac|iPhone|iPad/.test(navigator.platform), () => false);
  return (
    <button
      type="button"
      aria-label="Search"
      onClick={() => open()}
      className="flex h-10 shrink-0 items-center gap-2.5 rounded-full text-left text-callout text-fg-3 transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--fg)_9%,transparent)] hover:text-fg-2 max-xl:w-10 max-xl:justify-center xl:w-52 xl:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] xl:pr-2.5 xl:pl-3.5"
    >
      <Search className="size-[18px] max-xl:size-5" />
      <span className="flex-1 max-xl:hidden">Search</span>
      <kbd className="kbd max-xl:hidden">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

/** Round search button for page headers on phones and tablets. */
export function HeaderSearchButton({ className }: { className?: string }) {
  const { open } = useSearch();
  return (
    <button
      type="button"
      aria-label="Search"
      onClick={() => open()}
      className={cn("inline-flex size-10 items-center justify-center rounded-full text-fg-2 hover:bg-surface-2 lg:hidden", className)}
    >
      <Search className="size-5" />
    </button>
  );
}

/* ─── Recent searches (kept on this device only, per account) ─────────────── */

const RECENT_MAX = 8;
const recentKey = (userId: string) => `tg-recent-search:${userId}`;

function readRecent(userId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(recentKey(userId)) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function writeRecent(userId: string, list: string[]) {
  try {
    if (list.length) localStorage.setItem(recentKey(userId), JSON.stringify(list.slice(0, RECENT_MAX)));
    else localStorage.removeItem(recentKey(userId));
  } catch {
    /* storage full or blocked: recent searches are a convenience */
  }
}

/** Forget every account's recent searches on this device (used when signing out). */
export function clearRecentSearches() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith("tg-recent-search:")) localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

/* ─── The dialog ──────────────────────────────────────────────────────────── */

const noopSubscribe = () => () => {};

const SCOPE_LABEL: Record<SearchScope, string> = {
  all: "All", people: "People", activities: "Activities", clubs: "Clubs", communities: "Communities", events: "Events", posts: "Posts", videos: "Videos",
};
const PREVIEW_COUNT = { people: 5, activities: 4, communities: 4, posts: 4, videos: 4, clubs: 4, events: 4 } as const;

function SearchDialog({ open, initialQuery, onClose }: { open: boolean; initialQuery: string; onClose: () => void }) {
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>{open && <SearchPanel key="search" initialQuery={initialQuery} onClose={onClose} />}</AnimatePresence>,
    document.body,
  );
}

function SearchPanel({ initialQuery, onClose }: { initialQuery: string; onClose: () => void }) {
  const me = useUser();
  const searchAds = useAds("search", 1);
  const [q, setQ] = useState(initialQuery);
  const [debounced, setDebounced] = useState(initialQuery.trim());
  const [scope, setScope] = useState<SearchScope>("all");
  const [topic, setTopic] = useState<Interest | null>(null);
  const [nearMe, setNearMe] = useState(false);
  const [sort, setSort] = useState<"relevance" | "newest" | "popular">("relevance");
  const sortable = scope !== "all" && scope !== "people";
  const [recent, setRecent] = useState<string[]>(() => readRecent(me.id));
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Keep the page behind still, and give focus back to where it was on close.
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    input.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.replace(/\s+/g, " ").trim()), 220);
    return () => clearTimeout(t);
  }, [q]);

  const text = debounced.length >= 2 ? debounced : "";
  const active = !!text || !!topic;
  const params = new URLSearchParams({ q: text, scope });
  if (topic) params.set("interest", topic.id);
  if (nearMe) params.set("near", "1");
  if (sortable && sort !== "relevance") params.set("sort", sort);
  const { data, error, isLoading, isValidating } = useSWR<SearchResults>(active ? `/api/search?${params}` : null, {
    keepPreviousData: true,
    revalidateOnFocus: false,
  });
  const { data: topics } = useSWR<{ items: Interest[] }>("/api/interests", { revalidateOnFocus: false });

  const remember = useCallback(() => {
    const term = q.replace(/\s+/g, " ").trim();
    if (term.length < 2) return;
    setRecent((prev) => {
      const next = [term, ...prev.filter((x) => x.toLowerCase() !== term.toLowerCase())].slice(0, RECENT_MAX);
      writeRecent(me.id, next);
      return next;
    });
  }, [q, me.id]);

  const go = useCallback(() => {
    remember();
    onClose();
  }, [remember, onClose]);

  const removeRecent = (term: string) =>
    setRecent((prev) => {
      const next = prev.filter((x) => x !== term);
      writeRecent(me.id, next);
      return next;
    });

  // Arrow keys move between the input and the results.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === "Tab") {
      // Keep keyboard focus inside the dialog.
      const items = [...(panel.current?.querySelectorAll<HTMLElement>("input, button, a[href]") ?? [])].filter((el) => !el.hasAttribute("disabled"));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>("[data-result]") ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") (items[i + 1] ?? items[0]).focus();
    else if (i <= 0) input.current?.focus();
    else items[i - 1].focus();
  };

  const results = active ? data : undefined;
  const total = results
    ? results.people.length + results.activities.length + results.communities.length + results.posts.length + results.videos.length +
      results.clubs.length + results.events.length + results.interests.length
    : 0;
  const showAll = (s: SearchScope) => setScope(s);

  return (
    <div className="fixed inset-0 z-[85] flex justify-center sm:items-start sm:px-6 sm:pt-[9vh]" onKeyDown={onKeyDown}>
      <motion.div
        aria-hidden
        className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-[6px]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
      />
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        initial={{ opacity: 0, y: -12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.99 }}
        transition={{ type: "spring", damping: 34, stiffness: 420 }}
        className="glass-panel glass-strong relative flex h-dvh w-full flex-col overflow-hidden sm:h-auto sm:max-h-[78vh] sm:max-w-2xl sm:rounded-[var(--radius-sheet)]"
      >
        {/* Query */}
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3 sm:px-5 sm:pt-4">
          <Search className="size-5 shrink-0 text-fg-3" />
          <input
            ref={input}
            autoFocus
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            maxLength={60}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                remember();
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="Search people, activities, clubs…"
            aria-label="Search TOGETHER"
            className="h-11 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-fg-3 [&::-webkit-search-cancel-button]:hidden"
          />
          {active && (isLoading || isValidating) && <Spinner className="size-4" />}
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => { setQ(""); input.current?.focus(); }} className="inline-flex size-8 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2 hover:text-fg">
              <X className="size-4" />
            </button>
          )}
          <button type="button" onClick={onClose} className="h-9 rounded-full px-2 text-body font-semibold text-accent sm:hidden">
            Cancel
          </button>
          <kbd className="hidden rounded-[6px] bg-surface-2 px-1.5 text-[11px] leading-5 font-medium text-fg-3 sm:block">Esc</kbd>
        </div>

        {/* Filters */}
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line px-4 py-2.5 scrollbar-none sm:px-5" role="toolbar" aria-label="Search filters">
          {topic && (
            <Chip selected onClick={() => setTopic(null)} className="shrink-0">
              <InterestIcon name={topic.icon} className="size-3.5" /> {topic.name} <X className="size-3.5" aria-label="Remove topic" />
            </Chip>
          )}
          {topic && <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />}
          {SEARCH_SCOPES.map((s) => (
            <Chip key={s} selected={scope === s} onClick={() => setScope(s)} className="shrink-0">
              {SCOPE_LABEL[s]}
            </Chip>
          ))}
          <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />
          <Chip selected={nearMe} onClick={() => setNearMe((v) => !v)} className="shrink-0">
            <MapPin className="size-3.5" /> {nearMe && results?.city ? results.city : "Near me"}
          </Chip>
          {sortable && (
            <label className="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-caption text-fg-3">
              <ArrowDownUp className="size-3.5" aria-hidden />
              <span className="sr-only">Sort</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-8 cursor-pointer rounded-full border border-transparent bg-surface-2 pr-2 pl-2.5 text-caption font-semibold text-fg outline-none focus-visible:border-accent">
                <option value="relevance">Best match</option>
                <option value="newest">{scope === "events" ? "Recently added" : "Newest"}</option>
                <option value="popular">{scope === "events" ? "Most people going" : scope === "clubs" || scope === "communities" ? "Most members" : "Most popular"}</option>
              </select>
            </label>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 pb-[max(12px,env(safe-area-inset-bottom))] scrollbar-thin sm:px-3">
          {!active ? (
            <Start
              recent={recent}
              topics={topics?.items ?? []}
              onPick={(term) => { setQ(term); input.current?.focus(); }}
              onRemove={removeRecent}
              onClear={() => { setRecent([]); writeRecent(me.id, []); }}
              onTopic={(t) => setTopic(t)}
            />
          ) : error && !results ? (
            <p className="px-4 py-10 text-center text-body text-fg-2">Search isn&apos;t available right now. Please try again in a moment.</p>
          ) : !results ? (
            <ResultSkeleton />
          ) : nearMe && !results.city ? (
            <Hint
              title="Add your city to search near you"
              text="“Near me” uses the city on your profile. It is only used to filter results."
              action={<Link href="/profile/edit" onClick={onClose} className="font-semibold text-accent">Edit profile</Link>}
            />
          ) : total === 0 ? (
            <Hint
              title={text ? `No results for “${text}”` : "Nothing here yet"}
              text={
                scope === "people" && results.peopleHidden
                  ? "People search opens once your parent or guardian has confirmed your account."
                  : "Check the spelling, try a shorter word, or remove a filter."
              }
              action={
                scope !== "all" || nearMe || topic ? (
                  <button type="button" className="font-semibold text-accent" onClick={() => { setScope("all"); setNearMe(false); setTopic(null); }}>
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className={cn("space-y-1 transition-opacity", isValidating && "opacity-70")}>
              {results.interests.length > 0 && (
                <Section title="Topics">
                  <div className="flex flex-wrap gap-1.5 px-3 pb-2">
                    {results.interests.map((t) => (
                      <InterestPill key={t.id} interest={t} onClick={() => { setTopic(t); setQ(""); }} />
                    ))}
                  </div>
                </Section>
              )}
              {results.people.length > 0 && (
                <Section title="People" more={scope === "all" && results.people.length >= PREVIEW_COUNT.people ? () => showAll("people") : undefined}>
                  {results.people.map((p) => <PersonRow key={p.id} p={p} q={text} onGo={go} />)}
                </Section>
              )}
              {scope === "all" && results.peopleHidden && (
                <p className="px-4 py-2 text-caption text-fg-3">People search opens once your parent or guardian has confirmed your account.</p>
              )}
              {results.activities.length > 0 && (
                <Section title="Activities" more={scope === "all" && results.activities.length >= PREVIEW_COUNT.activities ? () => showAll("activities") : undefined}>
                  {results.activities.map((p) => <ActivityRow key={p.id} p={p} q={text} onGo={go} />)}
                </Section>
              )}
              {results.clubs.length > 0 && (
                <Section title="Clubs" more={scope === "all" && results.clubs.length >= PREVIEW_COUNT.clubs ? () => showAll("clubs") : undefined}>
                  {results.clubs.map((c) => <ClubRow key={c.id} c={c} q={text} onGo={go} />)}
                </Section>
              )}
              {results.communities.length > 0 && (
                <Section title="Communities" more={scope === "all" && results.communities.length >= PREVIEW_COUNT.communities ? () => showAll("communities") : undefined}>
                  {results.communities.map((c) => <CommunityRow key={c.id} c={c} q={text} onGo={go} />)}
                </Section>
              )}
              {scope === "communities" && nearMe && (
                <p className="px-4 py-2 text-caption text-fg-3">Communities are online and have no city, so “Near me” doesn&apos;t apply to them.</p>
              )}
              {results.events.length > 0 && (
                <Section title="Upcoming events" more={scope === "all" && results.events.length >= PREVIEW_COUNT.events ? () => showAll("events") : undefined}>
                  {results.events.map((e) => <EventRow key={e.id} e={e} q={text} onGo={go} />)}
                </Section>
              )}
              {results.posts.length > 0 && (
                <Section title="Posts" more={scope === "all" && results.posts.length >= PREVIEW_COUNT.posts ? () => showAll("posts") : undefined}>
                  {results.posts.map((p) => <PostRow key={p.id} p={p} q={text} onGo={go} />)}
                </Section>
              )}
              {results.videos.length > 0 && (
                <Section title="Videos" more={scope === "all" && results.videos.length >= PREVIEW_COUNT.videos ? () => showAll("videos") : undefined}>
                  {results.videos.map((p) => <PostRow key={p.id} p={p} q={text} onGo={go} video />)}
                </Section>
              )}
              {searchAds.ads[0] && (
                <div className="px-3 pt-3">
                  <SponsoredCard ad={searchAds.ads[0]} placement="search" />
                </div>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

/* ─── Pieces ──────────────────────────────────────────────────────────────── */

function Start({ recent, topics, onPick, onRemove, onClear, onTopic }: {
  recent: string[];
  topics: Interest[];
  onPick: (term: string) => void;
  onRemove: (term: string) => void;
  onClear: () => void;
  onTopic: (t: Interest) => void;
}) {
  return (
    <div className="space-y-2">
      {recent.length > 0 && (
        <Section title="Recent" action={<button type="button" onClick={onClear} className="text-caption font-semibold text-accent">Clear</button>}>
          <ul>
            {recent.map((term) => (
              <li key={term} className="group flex items-center rounded-[12px] hover:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)]">
                <button type="button" data-result onClick={() => onPick(term)} className="flex min-w-0 flex-1 items-center gap-3 rounded-[12px] px-3 py-2.5 text-left outline-none focus-visible:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)]">
                  <Clock className="size-4 shrink-0 text-fg-3" />
                  <span className="truncate text-body">{term}</span>
                </button>
                <button type="button" aria-label={`Remove “${term}” from recent searches`} onClick={() => onRemove(term)} className="mr-1.5 inline-flex size-8 items-center justify-center rounded-full text-fg-3 hover:text-fg">
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Explore topics">
        <div className="flex flex-wrap gap-1.5 px-3 pb-3">
          {topics.length === 0
            ? Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-8 w-24 rounded-full" />)
            : topics.slice(0, 18).map((t) => <InterestPill key={t.id} interest={t} onClick={() => onTopic(t)} />)}
        </div>
      </Section>
      <p className="flex items-center gap-2 px-4 pb-3 text-caption text-fg-3">
        <Sparkles className="size-3.5" /> Recent searches stay on this device and are cleared when you sign out.
      </p>
    </div>
  );
}

function Section({ title, children, more, action }: { title: string; children: ReactNode; more?: () => void; action?: ReactNode }) {
  return (
    <section className="pt-1">
      <div className="flex items-center justify-between px-3 pt-2 pb-1">
        <h3 className="text-micro font-semibold text-fg-3">{title}</h3>
        {more ? (
          <button type="button" onClick={more} className="tap text-caption font-semibold text-accent">See all</button>
        ) : action}
      </div>
      {children}
    </section>
  );
}

function Hint({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-4 flex size-14 items-center justify-center text-accent">
        <Search className="size-6" />
      </div>
      <h3 className="text-[17px] font-semibold">{title}</h3>
      <p className="mt-1.5 max-w-sm text-callout text-fg-2">{text}</p>
      {action && <div className="mt-4 text-body">{action}</div>}
    </div>
  );
}

function ResultSkeleton() {
  return (
    <div className="space-y-1 px-3 py-2" aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 py-2">
          <Skeleton className="size-11 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Marks every occurrence of the query in a piece of text. */
function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig"));
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? <mark key={i} className="rounded-[4px] bg-accent-soft px-0.5 text-fg">{part}</mark> : <span key={i}>{part}</span>,
      )}
    </>
  );
}

/** A short piece of a long text around the first match. */
function excerpt(text: string, q: string, size = 110) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= size) return clean;
  const at = q ? clean.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < size * 0.6) return clean.slice(0, size).trimEnd() + "…";
  const start = Math.max(0, at - Math.floor(size / 3));
  return "…" + clean.slice(start, start + size).trim() + "…";
}

const rowClass =
  "flex items-center gap-3 rounded-[12px] px-3 py-2.5 outline-none transition-colors hover:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] focus-visible:bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40";

function PersonRow({ p, q, onGo }: { p: SearchPerson; q: string; onGo: () => void }) {
  const facts = [
    p.isFriend ? "Friend" : p.following ? "Following" : null,
    p.mutualFriends > 0 ? `${p.mutualFriends} mutual ${p.mutualFriends === 1 ? "friend" : "friends"}` : null,
    p.sharedInterests > 0 ? `${p.sharedInterests} shared ${p.sharedInterests === 1 ? "interest" : "interests"}` : null,
  ].filter(Boolean);
  return (
    <Link href={`/u/${p.nickname}`} data-result onClick={onGo} className={rowClass}>
      <Avatar src={p.avatarUrl} name={p.nickname} size={44} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold"><Highlight text={p.displayName || p.nickname} q={q} /></span>
        <span className="block truncate text-caption text-fg-3">
          @<Highlight text={p.nickname} q={q} />
          {p.city ? ` · ${p.city}` : ""}
        </span>
        {facts.length > 0 && <span className="mt-0.5 block truncate text-micro font-medium text-fg-2">{facts.join(" · ")}</span>}
      </span>
      <Users className="size-4 shrink-0 text-fg-3" aria-hidden />
    </Link>
  );
}

function ClubRow({ c, q, onGo }: { c: ClubSummary; q: string; onGo: () => void }) {
  return (
    <Link href={`/clubs/${c.slug}`} data-result onClick={onGo} className={rowClass}>
      <Avatar src={c.logoUrl} name={c.name} size={44} className="rounded-[14px]" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate text-body font-semibold">
          <span className="truncate"><Highlight text={c.name} q={q} /></span>
          {c.status === "verified" && <ShieldCheck className="size-4 shrink-0 text-accent" aria-label="Verified club" />}
        </span>
        <span className="block truncate text-caption text-fg-3">
          {[c.category?.name, c.city, `${compact(c.memberCount)} ${c.memberCount === 1 ? "member" : "members"}`].filter(Boolean).join(" · ")}
        </span>
      </span>
      {c.myRole && <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">Joined</span>}
    </Link>
  );
}

function ActivityRow({ p, q, onGo }: { p: Post; q: string; onGo: () => void }) {
  const at = p.team?.eventAt ? new Date(p.team.eventAt) : null;
  const spots = p.team?.spots ?? null;
  const facts = [
    p.category?.name ?? p.team?.activity,
    at ? at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : p.team?.scheduleText,
    p.city,
    spots ? `${p.counts.accepted}/${spots} joined` : null,
  ].filter(Boolean);
  const state = p.viewer.isAuthor ? "Hosting" : p.viewer.application === "accepted" ? "Joined" : p.viewer.application === "pending" ? "Requested" : null;
  return (
    <Link href={`/post/${p.id}`} data-result onClick={onGo} className={rowClass}>
      {at ? (
        <span className="flex size-11 shrink-0 flex-col items-center justify-center rounded-[14px] bg-[color-mix(in_srgb,#22c55e_16%,transparent)] text-[#16a34a] dark:text-[#4ade80]">
          <span className="text-[10px] leading-none font-semibold">{at.toLocaleDateString("en-GB", { month: "short" })}</span>
          <span className="text-[17px] leading-tight font-semibold">{at.getDate()}</span>
        </span>
      ) : (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-[14px] bg-[color-mix(in_srgb,#22c55e_16%,transparent)] text-[#16a34a] dark:text-[#4ade80]">
          <Trophy className="size-5" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold"><Highlight text={p.title || excerpt(p.body, q, 80)} q={q} /></span>
        <span className="block truncate text-caption text-fg-3">{facts.join(" · ")}</span>
      </span>
      {state && <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">{state}</span>}
    </Link>
  );
}

function CommunityRow({ c, q, onGo }: { c: CommunitySummary; q: string; onGo: () => void }) {
  return (
    <Link href={`/communities/${c.slug}`} data-result onClick={onGo} className={rowClass}>
      <Avatar src={c.avatarUrl} name={c.name} size={44} className="rounded-[14px]" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate text-body font-semibold">
          <span className="truncate"><Highlight text={c.name} q={q} /></span>
          {c.visibility === "private" && <Lock className="size-3.5 shrink-0 text-fg-3" aria-label="Private community" />}
        </span>
        <span className="block truncate text-caption text-fg-3">
          {[c.category?.name, `${compact(c.memberCount)} ${c.memberCount === 1 ? "member" : "members"}`].filter(Boolean).join(" · ")}
        </span>
      </span>
      {c.myStatus === "active" ? (
        <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">Joined</span>
      ) : c.myStatus === "pending" ? (
        <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-2">Requested</span>
      ) : (
        <Hash className="size-4 shrink-0 text-fg-3" aria-hidden />
      )}
    </Link>
  );
}

function EventRow({ e, q, onGo }: { e: EventItem; q: string; onGo: () => void }) {
  const d = new Date(e.startsAt);
  return (
    <Link href={`/events/${e.id}`} data-result onClick={onGo} className={rowClass}>
      <span className="flex size-11 shrink-0 flex-col items-center justify-center rounded-[14px] bg-accent-soft text-accent">
        <span className="text-[10px] leading-none font-semibold">{d.toLocaleDateString("en-GB", { month: "short" })}</span>
        <span className="text-[17px] leading-tight font-semibold">{d.getDate()}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold"><Highlight text={e.title} q={q} /></span>
        <span className="block truncate text-caption text-fg-3">
          {d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · {e.venueName}, {e.city}
        </span>
      </span>
      {e.viewer.registered ? (
        <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">Going</span>
      ) : e.viewer.saved ? (
        <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-2">Saved</span>
      ) : (
        <CalendarDays className="size-4 shrink-0 text-fg-3" aria-hidden />
      )}
    </Link>
  );
}

function PostRow({ p, q, onGo, video }: { p: Post; q: string; onGo: () => void; video?: boolean }) {
  const image = p.media.find((m) => m.kind === "image");
  const clip = p.media.find((m) => m.kind === "video");
  const headline = p.title || excerpt(p.body, q, 90);
  const body = p.title ? excerpt(p.body, q, 100) : null;
  return (
    <Link href={`/post/${p.id}`} data-result onClick={onGo} className={cn(rowClass, "items-start")}>
      {video && clip ? (
        <span className="relative h-16 w-12 shrink-0 overflow-hidden rounded-[10px] bg-black">
          <video src={`${clip.url}#t=0.5`} preload="metadata" muted playsInline className="size-full object-cover" aria-hidden />
          <Play className="absolute inset-0 m-auto size-4 fill-white text-white drop-shadow" aria-hidden />
        </span>
      ) : image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image.url} alt="" loading="lazy" decoding="async" className="size-12 shrink-0 rounded-[10px] object-cover" />
      ) : (
        <span className="flex size-12 shrink-0 items-center justify-center rounded-[10px] bg-surface-2 text-fg-3">
          {video ? <Clapperboard className="size-5" /> : <FileText className="size-5" />}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-body leading-snug font-semibold"><Highlight text={headline} q={q} /></span>
        {body && <span className="mt-0.5 line-clamp-1 text-caption text-fg-2"><Highlight text={body} q={q} /></span>}
        <span className="mt-1 flex items-center gap-2 text-micro text-fg-3">
          <span className="truncate">@{p.author.nickname}{p.category ? ` · ${p.category.name}` : ""} · {timeAgo(p.createdAt)}</span>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <span className="flex items-center gap-0.5"><Heart className="size-3" />{compact(p.counts.likes)}</span>
            <span className="flex items-center gap-0.5"><MessageCircle className="size-3" />{compact(p.counts.comments)}</span>
          </span>
        </span>
      </span>
      <ArrowUpRight className="mt-1 size-4 shrink-0 text-fg-3" aria-hidden />
    </Link>
  );
}
