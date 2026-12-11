"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import useSWR from "swr";
import { ArrowRight, BadgeCheck, CalendarDays, Check, Hash, MessageCircle, Search, Trophy, UserPlus, Users, X } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Avatar, Button, ButtonLink, Skeleton } from "@/components/ui/core";
import { ClubCard, CommunityCard, EventCard } from "@/components/groups";
import { ActivityCard } from "@/components/activity-card";
import { HeroBand, Reveal } from "@/components/motion";
import { useSearch } from "@/components/search";
import { useBadges, useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { compact, timeAgo } from "@/lib/format";
import type { CommunitySummary, Discover, Post, SuggestedPerson } from "@/lib/types";

/**
 * The hub for everything outside your feed: people, activities, clubs,
 * communities and events. Every section is real data under the same rules as
 * its own page; a section with nothing to show says so and offers the next step.
 */
export default function DiscoverPage() {
  const me = useUser();
  const search = useSearch();
  const { data: d, isLoading } = useSWR<Discover>("/api/discover", { revalidateOnFocus: false });
  const { data: acts } = useSWR<{ items: Post[] }>("/api/activities?scope=open", { revalidateOnFocus: false });
  const { data: comms } = useSWR<{ items: CommunitySummary[] }>("/api/communities", { revalidateOnFocus: false });
  const communities = (comms?.items ?? []).filter((c) => c.myStatus !== "active").slice(0, 3);

  return (
    <>
      <PageHeader title="Discover" subtitle="People, activities and groups for you" bell />
      <PageBody width="xl">
        <HeroBand
          image="/landing/social_friends.webp"
          alt="Friends laughing together on a picnic blanket"
          eyebrow={`Hi ${me.displayName || me.nickname}`}
          title="Your people are out there."
          accent="Here's where to find them."
          text="Suggestions come from your interests, your city and the friends you already have. Nothing here is paid placement unless it says Promoted."
          actions={
            <button
              type="button"
              onClick={() => search.open()}
              className="press flex h-12 w-full max-w-md items-center gap-3 rounded-[14px] bg-white/12 px-4 text-left text-body text-white/70 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)] backdrop-blur-md hover:bg-white/16"
            >
              <Search className="size-5 text-white/80" />
              Search people, activities, clubs, events…
            </button>
          }
        />

        <QuickLinks />

        <Section title="Activities for you" overline="Join in" href="/activities" more="All activities" empty={acts && !acts.items.length ? <EmptyLine text="No open activities yet. Start one and people with the same interests can join." href="/create?type=event_participants" cta="Start an activity" /> : null}>
          {!acts ? <Grid>{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[248px] rounded-[var(--radius-card)]" />)}</Grid> : (
            <Grid>{acts.items.slice(0, 3).map((p) => <ActivityCard key={p.id} post={p} />)}</Grid>
          )}
        </Section>

        <Section title="People you may know" overline="Shared interests" href="/friends?tab=discover" more="Find friends" empty={d && !d.people.length ? <EmptyLine text={me.needsGuardian ? "Suggestions appear once a parent or guardian has agreed." : "No suggestions yet. Add interests and your city to your profile to meet people like you."} href="/profile/edit" cta="Edit profile" /> : null}>
          {isLoading || !d ? <Grid cols="people">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44 rounded-[var(--radius-card)]" />)}</Grid> : <People people={d.people} />}
        </Section>

        <Section title="Clubs for you" overline="Verified" href="/clubs" more="All clubs" empty={d && !d.clubs.length ? <EmptyLine text="No verified clubs match your interests or city yet." href="/clubs" cta="Browse clubs" /> : null}>
          {d && <Grid>{d.clubs.slice(0, 3).map((c) => <ClubCard key={c.id} club={c} />)}</Grid>}
        </Section>

        <Section title="Communities" overline="Talk and meet" href="/communities" more="All communities" empty={comms && !communities.length ? <EmptyLine text="No communities to join yet. Start one around something you love." href="/communities/new" cta="Create a community" /> : null}>
          {comms && <Grid>{communities.map((c) => <CommunityCard key={c.id} c={c} />)}</Grid>}
        </Section>

        <Section title={d?.city ? `Events in ${d.city}` : "Events near you"} overline="Next 30 days" href="/events" more="All events" empty={d && !d.events.length ? <EmptyLine text={d.city ? `No upcoming events in ${d.city} yet.` : "Add your city to see events near you."} href={d.city ? "/events" : "/profile/edit"} cta={d.city ? "Browse events" : "Add your city"} /> : null}>
          {d && <Grid>{d.events.slice(0, 3).map((e) => <EventCard key={e.id} event={e} />)}</Grid>}
        </Section>

        {d && d.discussions.length > 0 && (
          <Section title="Popular this week" overline="Discussions" href="/home" more="Open feed">
            <ul className="surface divide-y divide-line overflow-hidden rounded-[var(--radius-card)]">
              {d.discussions.map((p) => (
                <li key={p.id}>
                  <Link href={`/post/${p.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-[color-mix(in_srgb,var(--fg)_4%,transparent)]">
                    <Avatar src={p.author.avatarUrl} name={p.author.nickname} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-1 text-callout font-semibold">{p.title || p.body}</span>
                      <span className="text-micro text-fg-3">{p.author.nickname} · {timeAgo(p.createdAt)}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-caption text-fg-3"><MessageCircle className="size-4" />{compact(p.counts.comments)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </PageBody>
    </>
  );
}

/** The sections of the app, one tap away (the phone dock only has five slots). */
function QuickLinks() {
  const { badges } = useBadges();
  const links = [
    { href: "/friends", label: "Friends", text: "Requests and suggestions", icon: <Users />, badge: badges.friendRequests, tint: "#4c7dff" },
    { href: "/activities", label: "Activities", text: "Games, walks, study", icon: <Trophy />, tint: "#22c55e" },
    { href: "/clubs", label: "Clubs", text: "Verified, local", icon: <BadgeCheck />, tint: "#f59e0b" },
    { href: "/communities", label: "Communities", text: "Channels and voice", icon: <Hash />, tint: "#8b6cff" },
    { href: "/events", label: "Events", text: "What's on", icon: <CalendarDays />, tint: "#ec4899" },
  ];
  return (
    <nav aria-label="Sections" className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 2xl:grid-cols-5">
      {links.map((l, i) => (
        <Link
          key={l.href}
          href={l.href}
          style={{ "--i": i, "--tint": l.tint } as React.CSSProperties}
          className={cn("surface lift press reveal group relative flex items-center gap-3 overflow-hidden rounded-[16px] p-3", i === links.length - 1 && "max-sm:col-span-2 sm:max-2xl:col-span-2")}
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-[color-mix(in_srgb,var(--tint)_16%,transparent)] text-[var(--tint)] [&_svg]:size-5">{l.icon}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-callout font-semibold">
              {l.label}
              {!!l.badge && <span className="tabular rounded-full bg-accent px-1.5 text-[11px] leading-[18px] font-semibold text-white">{l.badge}</span>}
            </span>
            <span className="block truncate text-micro text-fg-3">{l.text}</span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-fg-3 transition-transform duration-200 group-hover:translate-x-0.5" />
        </Link>
      ))}
    </nav>
  );
}

function Section({ title, overline, href, more, empty, children }: { title: string; overline: string; href: string; more: string; empty?: ReactNode; children?: ReactNode }) {
  return (
    <Reveal className="mt-10">
      <section aria-label={title}>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-overline-label">{overline}</p>
            <h2 className="truncate font-display text-title-2 font-semibold">{title}</h2>
          </div>
          <Link href={href} className="group inline-flex shrink-0 items-center gap-1 text-callout font-semibold text-accent">
            {more} <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
        </div>
        {empty ?? children}
      </section>
    </Reveal>
  );
}

function Grid({ children, cols = "cards" }: { children: ReactNode; cols?: "cards" | "people" }) {
  return <div className={cn("grid gap-4", cols === "cards" ? "sm:grid-cols-2 xl:grid-cols-3" : "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4")}>{children}</div>;
}

function EmptyLine({ text, href, cta }: { text: string; href: string; cta: string }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] border border-dashed border-line-strong px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-callout text-fg-2">{text}</p>
      <ButtonLink href={href} size="sm" variant="secondary" className="shrink-0">{cta}</ButtonLink>
    </div>
  );
}

/** Suggested people with Add / Not now, answered instantly. */
function People({ people }: { people: SuggestedPerson[] }) {
  const toast = useToast();
  const [state, setState] = useState<Record<string, "sent" | "gone">>({});
  const visible = people.filter((p) => state[p.id] !== "gone");
  if (!visible.length) return <EmptyLine text="That's everyone for now. New suggestions appear as people join." href="/friends?tab=discover" cta="Find friends" />;
  return (
    <Grid cols="people">
      {visible.slice(0, 8).map((p) => (
        <div key={p.id} className="surface lift relative flex flex-col items-center gap-2 rounded-[var(--radius-card)] p-4 text-center">
          <button
            type="button"
            aria-label={`Not now: ${p.nickname}`}
            onClick={async () => {
              setState((s) => ({ ...s, [p.id]: "gone" }));
              await api("/api/friends/skip", { body: { targetId: p.id } }).catch(() => null);
            }}
            className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2 hover:text-fg"
          >
            <X className="size-4" />
          </button>
          <Link href={`/u/${p.nickname}`} className="flex flex-col items-center gap-2">
            <Avatar src={p.avatarUrl} name={p.nickname} size={60} />
            <span className="w-full max-w-[12rem] truncate text-callout font-semibold">{p.displayName || p.nickname}</span>
          </Link>
          <span className="line-clamp-1 text-micro text-fg-3">{p.reason}</span>
          <Button
            size="sm"
            variant={state[p.id] === "sent" ? "secondary" : "soft"}
            disabled={state[p.id] === "sent"}
            className="mt-1 w-full"
            onClick={async () => {
              setState((s) => ({ ...s, [p.id]: "sent" }));
              try {
                await api("/api/friends/requests", { body: { targetId: p.id, source: "search" } });
              } catch (e) {
                setState((s) => {
                  const n = { ...s };
                  delete n[p.id];
                  return n;
                });
                toast.error(e);
              }
            }}
          >
            {state[p.id] === "sent" ? <><Check className="size-4" /> Requested</> : <><UserPlus className="size-4" /> Add friend</>}
          </Button>
        </div>
      ))}
    </Grid>
  );
}

