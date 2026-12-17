"use client";

import { useState } from "react";
import useSWR from "swr";
import { CalendarDays, CalendarPlus, LayoutList, Search } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { PageLead } from "@/components/motion";
import { ButtonLink, Empty, ErrorState, Input, Select, Skeleton, Switch, Tabs } from "@/components/ui/core";
import { EventCard } from "@/components/groups";
import { useInterests } from "@/components/pickers";
import type { EventItem } from "@/lib/types";
import { EventCalendar } from "./calendar";

type Scope = "upcoming" | "mine" | "saved" | "managing";

export default function EventsPage() {
  const interests = useInterests();
  const [scope, setScope] = useState<Scope>("upcoming");
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const [past, setPast] = useState(false);
  const [view, setView] = useState<"list" | "calendar">("list");
  const params = new URLSearchParams({ scope });
  if (q.trim()) params.set("q", q.trim());
  if (city.trim()) params.set("city", city.trim());
  if (category) params.set("category", category);
  if (past && scope !== "upcoming") params.set("past", "1");
  const { data, error, isLoading, mutate } = useSWR<{ items: EventItem[] }>(view === "list" ? `/api/events?${params}` : null, { keepPreviousData: true });
  const empty = {
    upcoming: { title: q || city || category ? "No events match your search" : "No upcoming events yet", text: "Verified clubs and communities publish their events here." },
    mine: { title: past ? "No past events" : "You're not registered for anything yet", text: "Register for an event and it shows up here." },
    saved: { title: "Nothing saved", text: "Tap the bookmark on an event to keep it for later." },
    managing: { title: "You don't organise any events", text: "Owners and managers of verified clubs and community moderators can create events." },
  }[scope];
  return (
    <>
      <PageHeader width="lg" title="Events" lead bell actions={<ButtonLink href="/events/new" size="sm" variant="secondary"><CalendarPlus className="size-4" /> New</ButtonLink>} />
      <PageBody width="lg">
        <PageLead
          className="mb-6"
          image="/landing/event_open_mic.webp"
          alt="A singer performing at an open-mic night in a small café"
          focus="center 35%"
          title="Something on this week. Go together."
          text="Concerts, matches, workshops and meetups at real places. Save the ones you like and see who else is going."
          actions={<ButtonLink href="/events/new" className="max-lg:hidden"><CalendarPlus className="size-4" /> New event</ButtonLink>}
        />
        <Tabs value={scope} onChange={(v) => { setScope(v); setPast(false); }} className="mb-4" items={[{ value: "upcoming", label: "Upcoming" }, { value: "mine", label: "Going" }, { value: "saved", label: "Saved" }, { value: "managing", label: "Organising" }]} />
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="relative min-w-52 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[18px] -translate-y-1/2 text-fg-3" />
            <Input aria-label="Search events" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search events" className="pl-11" />
          </div>
          <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="w-44">
            <option value="">All categories</option>
            {(interests ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
          <Input aria-label="City" value={city} onChange={(e) => setCity(e.target.value)} placeholder="City" className="w-36" />
          {scope !== "upcoming" && view === "list" && <Switch checked={past} onChange={setPast} label="Past" />}
          <Tabs
            value={view}
            onChange={setView}
            className="ml-auto"
            items={[{ value: "list", label: <><LayoutList /> List</> }, { value: "calendar", label: <><CalendarDays /> Calendar</> }]}
          />
        </div>
        {view === "calendar" ? (
          <EventCalendar filters={params} />
        ) : isLoading && !data ? (
          <div className="grid gap-3 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36 rounded-card" />)}</div>
        ) : error ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : !data?.items.length ? (
          <Empty icon={<CalendarDays />} title={empty.title} text={empty.text} action={scope === "managing" ? <ButtonLink href="/events/new">Create an event</ButtonLink> : scope !== "upcoming" ? undefined : <ButtonLink href="/clubs" variant="soft">Browse clubs</ButtonLink>} />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">{data.items.map((e) => <EventCard key={e.id} event={e} />)}</div>
        )}
      </PageBody>
    </>
  );
}
