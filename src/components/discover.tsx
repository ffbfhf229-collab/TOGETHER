"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import useSWR from "swr";
import { AnimatePresence, motion } from "motion/react";
import { MapPin, MessageCircle, ShieldCheck, UserPlus, X, Check } from "lucide-react";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { compact } from "@/lib/format";
import type { ClubSummary, Discover, EventItem, Post, SuggestedPerson } from "@/lib/types";
import { Avatar, ButtonLink } from "./ui/core";
import { useToast } from "./ui/toast";

/** Shared data for the rail (desktop) and the inline block (phone/tablet). */
function useDiscover() {
  return useSWR<Discover>("/api/discover", { revalidateOnFocus: false, dedupingInterval: 60_000 });
}

/** People cards keep their own state so "Add" and "Not now" respond instantly. */
function usePeopleActions() {
  const toast = useToast();
  const [state, setState] = useState<Record<string, "sent" | "gone">>({});
  const add = async (p: SuggestedPerson) => {
    setState((s) => ({ ...s, [p.id]: "sent" }));
    try {
      await api("/api/friends/requests", { body: { targetId: p.id, source: "search" } });
    } catch (e) {
      setState((s) => {
        const next = { ...s };
        delete next[p.id];
        return next;
      });
      toast.error(e);
    }
  };
  const skip = async (p: SuggestedPerson) => {
    setState((s) => ({ ...s, [p.id]: "gone" }));
    await api("/api/friends/skip", { body: { targetId: p.id } }).catch(() => null);
  };
  return { state, add, skip };
}

const has = (d?: Discover) => !!d && (d.people.length + d.clubs.length + d.events.length + d.discussions.length > 0);

/* ─── Desktop rail ────────────────────────────────────────────────────────── */

export function DiscoverRail() {
  const { data } = useDiscover();
  const people = usePeopleActions();
  if (!data) {
    return (
      <div className="space-y-4" aria-hidden>
        {[0, 1].map((i) => <div key={i} className="skeleton h-52 rounded-[var(--radius-card)]" />)}
      </div>
    );
  }
  const visiblePeople = data.people.filter((p) => people.state[p.id] !== "gone");
  return (
    <div className="space-y-4">
      {visiblePeople.length > 0 && (
        <RailCard title="People you may know" href="/friends">
          <ul className="space-y-1">
            <AnimatePresence initial={false}>
              {visiblePeople.slice(0, 4).map((p) => (
                <motion.li key={p.id} layout exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }}>
                  <PersonLine p={p} sent={people.state[p.id] === "sent"} onAdd={() => people.add(p)} onSkip={() => people.skip(p)} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </RailCard>
      )}
      {data.events.length > 0 && (
        <RailCard title={`Coming up in ${data.city}`} href="/events">
          <ul className="space-y-1">{data.events.map((e) => <li key={e.id}><EventLine e={e} /></li>)}</ul>
        </RailCard>
      )}
      {data.clubs.length > 0 && (
        <RailCard title="Clubs for you" href="/clubs">
          <ul className="space-y-1">{data.clubs.map((c) => <li key={c.id}><ClubLine c={c} /></li>)}</ul>
        </RailCard>
      )}
      {data.discussions.length > 0 && (
        <RailCard title="Popular discussions">
          <ul className="space-y-1">{data.discussions.map((p) => <li key={p.id}><DiscussionLine p={p} /></li>)}</ul>
        </RailCard>
      )}
      {!has(data) && !data.city && (
        <RailCard title="Get suggestions">
          <p className="px-2 pb-1 text-callout text-fg-2">
            Add your city in <Link href="/profile/edit" className="font-semibold text-accent">Edit profile</Link> to see events and clubs near you.
          </p>
        </RailCard>
      )}
      {!has(data) && data.city && (
        <RailCard title={`Around ${data.city}`}>
          <p className="px-2 text-callout text-fg-2">Nothing coming up nearby yet. Start something, or look a little further.</p>
          <div className="flex flex-wrap gap-2 px-2 pt-3 pb-1">
            <ButtonLink href="/communities/new" size="sm" variant="secondary">Start a community</ButtonLink>
            <ButtonLink href="/events" size="sm" variant="ghost">Browse events</ButtonLink>
          </div>
        </RailCard>
      )}
    </div>
  );
}

function RailCard({ title, href, children }: { title: string; href?: string; children: ReactNode }) {
  return (
    <section className="surface rounded-[var(--radius-card)] p-3">
      <div className="flex items-center justify-between px-2 pt-1 pb-2">
        <h2 className="text-callout font-semibold">{title}</h2>
        {href && <Link href={href} className="rounded-[6px] text-caption font-semibold text-accent hover:underline">See all</Link>}
      </div>
      {children}
    </section>
  );
}

const line = "flex items-center gap-3 rounded-2xl px-2 py-2 transition-colors hover:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)]";

function PersonLine({ p, sent, onAdd, onSkip }: { p: SuggestedPerson; sent: boolean; onAdd: () => void; onSkip: () => void }) {
  return (
    <div className="group flex items-center gap-1">
      <Link href={`/u/${p.nickname}`} className={cn(line, "min-w-0 flex-1 pr-1")}>
        <Avatar src={p.avatarUrl} name={p.nickname} size={40} />
        <span className="min-w-0">
          <span className="block truncate text-callout font-semibold">{p.displayName || p.nickname}</span>
          <span className="block truncate text-micro text-fg-3">{p.reason}</span>
        </span>
      </Link>
      {sent ? (
        <span className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-micro font-semibold text-success"><Check className="size-3.5" /> Sent</span>
      ) : (
        <>
          <button type="button" onClick={onAdd} aria-label={`Send ${p.nickname} a friend request`} className="inline-flex size-8 items-center justify-center rounded-full bg-accent-soft text-accent transition hover:bg-accent hover:text-white">
            <UserPlus className="size-4" />
          </button>
          <button type="button" onClick={onSkip} aria-label={`Don't suggest ${p.nickname} for now`} className="inline-flex size-8 items-center justify-center rounded-full text-fg-3 opacity-60 transition group-hover:opacity-100 hover:bg-surface-2 hover:text-fg focus-visible:opacity-100">
            <X className="size-4" />
          </button>
        </>
      )}
    </div>
  );
}

function EventLine({ e }: { e: EventItem }) {
  const d = new Date(e.startsAt);
  return (
    <Link href={`/events/${e.id}`} className={line}>
      <span className="flex size-10 shrink-0 flex-col items-center justify-center rounded-xl bg-accent-soft text-accent">
        <span className="text-[9px] leading-none font-semibold uppercase">{d.toLocaleDateString("en-GB", { month: "short" })}</span>
        <span className="text-body leading-tight font-semibold">{d.getDate()}</span>
      </span>
      <span className="min-w-0">
        <span className="block truncate text-callout font-semibold">{e.title}</span>
        <span className="block truncate text-micro text-fg-3">
          {d.toLocaleDateString("en-GB", { weekday: "short" })} {d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · {e.venueName}
        </span>
      </span>
    </Link>
  );
}

function ClubLine({ c }: { c: ClubSummary }) {
  return (
    <Link href={`/clubs/${c.slug}`} className={line}>
      <Avatar src={c.logoUrl} name={c.name} size={40} className="rounded-xl" />
      <span className="min-w-0">
        <span className="flex items-center gap-1 truncate text-callout font-semibold">
          <span className="truncate">{c.name}</span>
          {c.status === "verified" && <ShieldCheck className="size-3.5 shrink-0 text-accent" aria-label="Verified club" />}
        </span>
        <span className="block truncate text-micro text-fg-3">{[c.category?.name, c.city, `${compact(c.memberCount)} ${c.memberCount === 1 ? "member" : "members"}`].filter(Boolean).join(" · ")}</span>
      </span>
    </Link>
  );
}

function DiscussionLine({ p }: { p: Post }) {
  const text = p.title || p.body;
  return (
    <Link href={`/post/${p.id}`} className={cn(line, "items-start")}>
      <Avatar src={p.author.avatarUrl} name={p.author.nickname} size={28} className="mt-0.5" />
      <span className="min-w-0">
        <span className="line-clamp-2 text-callout leading-snug font-medium">{text}</span>
        <span className="mt-0.5 flex items-center gap-1 text-micro text-fg-3">
          <MessageCircle className="size-3" /> {compact(p.counts.comments)} · {p.author.nickname}
        </span>
      </span>
    </Link>
  );
}

/* ─── Phone / tablet: a compact block inside the feed ─────────────────────── */

export function DiscoverInline() {
  const { data } = useDiscover();
  const people = usePeopleActions();
  if (!has(data)) return null;
  const visiblePeople = data!.people.filter((p) => people.state[p.id] !== "gone");
  if (!visiblePeople.length && !data!.events.length) return null;
  return (
    <section className="surface rounded-[var(--radius-card)] py-3" aria-label="Suggestions">
      {visiblePeople.length > 0 && (
        <>
          <div className="flex items-center justify-between px-4 pb-2">
            <h2 className="text-callout font-semibold">People you may know</h2>
            <Link href="/friends" className="rounded-[6px] text-caption font-semibold text-accent">See all</Link>
          </div>
          <ul className="flex snap-x gap-2.5 overflow-x-auto px-4 pb-1 scrollbar-none">
            {visiblePeople.map((p) => {
              const sent = people.state[p.id] === "sent";
              return (
                <li key={p.id} className="relative w-36 shrink-0 snap-start rounded-[16px] border border-line bg-surface-2/50 p-3 text-center">
                  <button type="button" onClick={() => people.skip(p)} aria-label={`Don't suggest ${p.nickname} for now`} className="absolute top-1.5 right-1.5 inline-flex size-7 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2">
                    <X className="size-3.5" />
                  </button>
                  <Link href={`/u/${p.nickname}`} className="block">
                    <Avatar src={p.avatarUrl} name={p.nickname} size={56} className="mx-auto" />
                    <span className="mt-2 block truncate text-callout font-semibold">{p.displayName || p.nickname}</span>
                    <span className="block truncate text-[11px] text-fg-3">{p.reason}</span>
                  </Link>
                  <button
                    type="button"
                    disabled={sent}
                    onClick={() => people.add(p)}
                    className={cn("mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1 rounded-full text-caption font-semibold transition", sent ? "text-success" : "bg-accent text-white active:scale-95")}
                  >
                    {sent ? <><Check className="size-3.5" /> Sent</> : <><UserPlus className="size-3.5" /> Add</>}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {data!.events.length > 0 && (
        <div className={cn(visiblePeople.length > 0 && "mt-3 border-t border-line pt-3")}>
          <div className="flex items-center justify-between px-4 pb-1">
            <h2 className="flex items-center gap-1.5 text-body font-semibold"><MapPin className="size-4 text-accent" /> Coming up in {data!.city}</h2>
            <Link href="/events" className="text-caption font-semibold text-accent">See all</Link>
          </div>
          <ul className="px-2">
            {data!.events.slice(0, 2).map((e) => <li key={e.id}><EventLine e={e} /></li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
