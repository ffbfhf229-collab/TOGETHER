"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import useSWR from "swr";
import { ArrowRight, BadgeCheck, Bot, CalendarDays, Check, Hash, MessageCircle, Search, Trophy, UserPlus, Users, X } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Avatar, Button, ButtonLink, Skeleton } from "@/components/ui/core";
import { ClubCard, CommunityCard, EventCard } from "@/components/groups";
import { ActivityCard } from "@/components/activity-card";
import { PageLead, Reveal } from "@/components/motion";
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
      <PageHeader width="xl" title="Discover" lead bell />
      <PageBody width="xl">
        <PageLead
          image="/landing/social_friends.webp"
          alt="Friends laughing together on a picnic blanket"
          title="Your people are out there. Here's where to find them."
          text="Suggestions come from your interests, your city and the friends you already have. Nothing here is paid placement unless it says Promoted."
          actions={
            <>
              <Button onClick={() => search.open()}><Search /> Search TOGETHER</Button>
              <ButtonLink href="/assistant" variant="secondary"><Bot /> Ask TOGETHER AI</ButtonLink>
            </>
          }
        />

        <QuickLinks />

        <Section title="Activities for you" href="/activities" more="All activities" empty={acts && !acts.items.length ? <EmptyLine text="No open activities yet. Start one and people with the same interests can join." href="/create?type=event_participants" cta="Start an activity" /> : null}>
          {!acts ? <Grid>{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[248px] rounded-[var(--radius-card)]" />)}</Grid> : (
            <Grid>{acts.items.slice(0, 3).map((p) => <ActivityCard key={p.id} post={p} />)}</Grid>
          )}
        </Section>

        <Section title="People you may know" href="/friends?tab=discover" more="Find friends" empty={d && !d.people.length ? <EmptyLine text={me.needsGuardian ? "Suggestions appear once a parent or guardian has agreed." : "No suggestions yet. Add interests and your city to your profile to meet people like you."} href="/profile/edit" cta="Edit profile" /> : null}>
          {isLoading || !d ? <Grid cols="people">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44 rounded-[var(--radius-card)]" />)}</Grid> : <People people={d.people} />}
        </Section>

        <Section title="Clubs for you" href="/clubs" more="All clubs" empty={d && !d.clubs.length ? <EmptyLine text="No verified clubs match your interests or city yet." href="/clubs" cta="Browse clubs" /> : null}>
          {d && <Grid>{d.clubs.slice(0, 3).map((c) => <ClubCard key={c.id} club={c} />)}</Grid>}
        </Section>

        <Section title="Communities" href="/communities" more="All communities" empty={comms && !communities.length ? <EmptyLine text="No communities to join yet. Start one around something you love." href="/communities/new" cta="Create a community" /> : null}>
          {comms && <Grid>{communities.map((c) => <CommunityCard key={c.id} c={c} />)}</Grid>}
        </Section>

        <Section title={d?.city ? `Events in ${d.city}` : "Events near you"} href="/events" more="All events" empty={d && !d.events.length ? <EmptyLine text={d.city ? `No upcoming events in ${d.city} yet.` : "Add your city to see events near you."} href={d.city ? "/events" : "/profile/edit"} cta={d.city ? "Browse events" : "Add your city"} /> : null}>
          {d && <Grid>{d.events.slice(0, 3).map((e) => <EventCard key={e.id} event={e} />)}</Grid>}
        </Section>

        {d && d.discussions.length > 0 && (
          <Section title="Popular this week" href="/home" more="Open feed">
            <ul className="divide-y divide-line">
              {d.discussions.map((p) => (
                <li key={p.id}>
                  <Link href={`/post/${p.id}`} className="group flex items-center gap-3 py-3.5">
                    <Avatar src={p.author.avatarUrl} name={p.author.nickname} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-1 text-callout font-semibold group-hover:text-accent">{p.title || p.body}</span>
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
    { href: "/friends", label: "Friends", icon: <Users />, badge: badges.friendRequests },
    { href: "/activities", label: "Activities", icon: <Trophy /> },
    { href: "/clubs", label: "Clubs", icon: <BadgeCheck /> },
    { href: "/communities", label: "Communities", icon: <Hash /> },
    { href: "/events", label: "Events", icon: <CalendarDays /> },
  ];
  return (
    <nav aria-label="Sections" className="scrollbar-none -mx-4 mt-8 flex overflow-x-auto border-y border-line px-2 sm:mx-0 sm:px-0">
      {links.map((l) => (
        <Link key={l.href} href={l.href} className="press group flex min-w-fit flex-1 items-center justify-center gap-2 px-3.5 py-4 text-callout font-semibold text-fg-2 hover:text-fg [&_svg]:size-5 [&_svg]:text-fg-3 [&_svg]:transition-colors hover:[&_svg]:text-accent">
          {l.icon}
          {l.label}
          {!!l.badge && <span className="tabular rounded-full bg-accent px-1.5 text-[11px] leading-[18px] font-semibold text-on-accent">{l.badge}</span>}
        </Link>
      ))}
    </nav>
  );
}

function Section({ title, href, more, empty, children }: { title: string; href: string; more: string; empty?: ReactNode; children?: ReactNode }) {
  return (
    <Reveal className="mt-12">
      <section aria-label={title}>
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h2 className="truncate text-title-2">{title}</h2>
          <Link href={href} className="tap group inline-flex shrink-0 items-center gap-1 text-callout font-semibold text-accent">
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
    <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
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
        <div key={p.id} className="relative flex flex-col items-center gap-2 py-2 text-center">
          <button
            type="button"
            aria-label={`Not now: ${p.nickname}`}
            onClick={async () => {
              setState((s) => ({ ...s, [p.id]: "gone" }));
              await api("/api/friends/skip", { body: { targetId: p.id } }).catch(() => null);
            }}
            className="absolute top-0 right-2 flex size-8 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2 hover:text-fg"
          >
            <X className="size-4" />
          </button>
          <Link href={`/u/${p.nickname}`} className="flex flex-col items-center gap-2">
            <Avatar src={p.avatarUrl} name={p.nickname} userId={p.id} size={76} />
            <span className="w-full max-w-[12rem] truncate text-callout font-semibold">{p.displayName || p.nickname}</span>
          </Link>
          <span className="line-clamp-1 text-micro text-fg-3">{p.reason}</span>
          <Button
            size="sm"
            variant={state[p.id] === "sent" ? "secondary" : "soft"}
            disabled={state[p.id] === "sent"}
            className="mt-1"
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

