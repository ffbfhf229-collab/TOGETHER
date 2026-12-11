"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { CalendarPlus, LocateFixed, MapPin, Plus, Search, Sparkles, Users } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Avatar, Button, ButtonLink, Chip, Empty, ErrorState, Input, InterestIcon, Select, Skeleton, Tabs } from "@/components/ui/core";
import { ActivityCard } from "@/components/activity-card";
import { HeroBand } from "@/components/motion";
import { useInterests } from "@/components/pickers";
import { plural } from "@/lib/format";
import { ACTIVITY_CATEGORIES, ACTIVITY_WHEN, type ActivityScope, type ActivityWhen } from "@/lib/constants";
import type { Post, SearchResults } from "@/lib/types";

type Page = { items: Post[]; nextOffset: number | null; city: string | null; needsCity: boolean };

const SCOPES: { value: ActivityScope; label: string }[] = [
  { value: "open", label: "Discover" },
  { value: "joined", label: "Joined" },
  { value: "hosting", label: "Hosting" },
];

export default function ActivitiesPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const interests = useInterests();
  const [scope, setScope] = useState<ActivityScope>((["open", "joined", "hosting"] as const).find((s) => s === sp.get("scope")) ?? "open");
  const [category, setCategory] = useState(sp.get("category") ?? "");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [near, setNear] = useState(false);
  const [when, setWhen] = useState<ActivityWhen>("any");

  // Typing settles for a moment before the list reloads.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  // Keep scope and category in the address so the page can be shared and reloaded.
  useEffect(() => {
    const p = new URLSearchParams();
    if (scope !== "open") p.set("scope", scope);
    if (category) p.set("category", category);
    const s = p.toString();
    router.replace(s ? `/activities?${s}` : "/activities", { scroll: false });
  }, [scope, category, router]);

  const params = useMemo(() => {
    const p = new URLSearchParams({ scope });
    if (category) p.set("category", category);
    if (query) p.set("q", query);
    if (near) p.set("near", "1");
    else if (city.trim()) p.set("city", city.trim());
    if (when !== "any") p.set("when", when);
    return p.toString();
  }, [scope, category, query, city, near, when]);

  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<Page>(
    (i, prev: Page | null) => (i > 0 && !prev?.nextOffset ? null : `/api/activities?${params}${i > 0 ? `&offset=${prev!.nextOffset}` : ""}`),
    { revalidateFirstPage: false, keepPreviousData: true },
  );
  const items = data?.flatMap((p) => p.items) ?? [];
  const more = !!data?.[data.length - 1]?.nextOffset;
  const loadingMore = size > 0 && data && typeof data[size - 1] === "undefined";
  const needsCity = data?.[0]?.needsCity;
  const filtered = !!(category || query || city.trim() || near || when !== "any");
  const picked = ACTIVITY_CATEGORIES.find((c) => c.id === category);
  const interest = interests?.find((i) => i.id === category);
  const createHref = `/create?type=event_participants${picked ? `&category=${picked.id}` : ""}`;

  return (
    <>
      <PageHeader title="Activities" subtitle="Play, watch, study or make something together" bell actions={<ButtonLink href={createHref} size="sm"><Plus className="size-4" /> New<span className="max-sm:hidden"> activity</span></ButtonLink>} />
      <PageBody width="xl">
        <HeroBand
          image="/landing/football_5aside.webp"
          alt="Friends playing five-a-side football in the evening"
          eyebrow="Activities"
          title="Find something to do."
          accent="Find people to do it with."
          text="Football on Saturday, a study session before exams, a ride along the river: every activity here was posted by a real member, and you join by asking the host."
          actions={
            <>
              <ButtonLink href={createHref} size="lg" variant="inverted" className="!bg-white !text-[#0b0d12]"><CalendarPlus className="size-[18px]" /> Start an activity</ButtonLink>
              <Button size="lg" variant="ghost" className="text-white hover:bg-white/10" onClick={() => setScope("joined")}>What I joined</Button>
            </>
          }
        />

        <div className="mt-6 flex flex-col gap-4">
          <Tabs value={scope} onChange={setScope} items={SCOPES} className="self-start" />

          <div role="group" aria-label="Category" className="fade-x -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0">
            <Chip selected={!category} onClick={() => setCategory("")}><Sparkles className="size-4" /> All</Chip>
            {ACTIVITY_CATEGORIES.map((c) => {
              const i = interests?.find((x) => x.id === c.id);
              return (
                <Chip key={c.id} selected={category === c.id} color={i?.color} onClick={() => setCategory(category === c.id ? "" : c.id)} className="shrink-0">
                  {i && <span style={{ color: i.color }} className="inline-flex"><InterestIcon name={i.icon} /></span>}
                  {c.label}
                </Chip>
              );
            })}
            <Chip selected={category === "other"} onClick={() => setCategory(category === "other" ? "" : "other")} className="shrink-0">Other</Chip>
          </div>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[18px] -translate-y-1/2 text-fg-3" />
              <Input aria-label="Search activities" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: 5-a-side, chess, exam prep…" className="pl-11" />
            </div>
            <div className="flex gap-2">
              <Input aria-label="City" value={near ? (data?.[0]?.city ?? "") : city} disabled={near} onChange={(e) => setCity(e.target.value)} placeholder="Any city" className="w-full sm:w-40" />
              <Button variant={near ? "soft" : "secondary"} aria-pressed={near} onClick={() => setNear((n) => !n)} className="shrink-0">
                <LocateFixed className="size-4" /> Near me
              </Button>
            </div>
            <Select aria-label="When" value={when} onChange={(e) => setWhen(e.target.value as ActivityWhen)} className="sm:w-40">
              {ACTIVITY_WHEN.map((w) => <option key={w.v} value={w.v}>{w.label}</option>)}
            </Select>
          </div>
        </div>

        <section aria-label="Activities" aria-busy={isLoading} className="mt-6">
          {isLoading && !data ? (
            <div role="status" aria-label="Loading activities" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-[248px] rounded-[var(--radius-card)]" />)}
            </div>
          ) : error ? (
            <ErrorState error={error} retry={() => mutate()} />
          ) : needsCity ? (
            <Empty icon={<MapPin />} title="Add your city to see what's near you" text="Your city is only used to match activities and is hidden from others if you choose." action={<ButtonLink href="/profile/edit">Add your city</ButtonLink>} />
          ) : !items.length ? (
            <EmptyActivities scope={scope} filtered={filtered} label={picked?.label} createHref={createHref} onReset={() => { setCategory(""); setQ(""); setCity(""); setNear(false); setWhen("any"); }} />
          ) : (
            <>
              <p className="mb-3 text-caption text-fg-3" aria-live="polite">
                {more ? `${items.length}+ activities` : plural(items.length, "activity", "activities")}
                {data?.[0]?.city ? ` in ${data[0].city}` : ""}
              </p>
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((p, i) => (
                  <li key={p.id} className="reveal" style={{ "--i": i % 12 } as React.CSSProperties}>
                    <ActivityCard post={p} />
                  </li>
                ))}
              </ul>
              {more && (
                <div className="mt-6 flex justify-center">
                  <Button variant="secondary" loading={!!loadingMore} onClick={() => setSize(size + 1)}>Show more</Button>
                </div>
              )}
            </>
          )}
        </section>

        {interest && scope === "open" && <PeopleInto interestId={interest.id} label={picked?.label ?? interest.name} />}
      </PageBody>
    </>
  );
}

function EmptyActivities({ scope, filtered, label, createHref, onReset }: { scope: ActivityScope; filtered: boolean; label?: string; createHref: string; onReset: () => void }) {
  if (scope === "joined") {
    return <Empty icon={<Users />} title="You haven't joined an activity yet" text="Ask to join one in Discover. When the host accepts, you'll get the team chat." />;
  }
  if (scope === "hosting") {
    return <Empty icon={<CalendarPlus />} title="You're not hosting anything" text="Post what you want to do, when and where. People ask to join and you decide who's in." action={<ButtonLink href={createHref}>Start an activity</ButtonLink>} />;
  }
  if (filtered) {
    return (
      <Empty
        icon={<Search />}
        title={label ? `No ${label.toLowerCase()} activities match` : "Nothing matches these filters"}
        text="Try another day or city, or be the first and start one."
        action={<div className="flex flex-wrap justify-center gap-2"><Button variant="secondary" onClick={onReset}>Clear filters</Button><ButtonLink href={createHref}>Start one</ButtonLink></div>}
      />
    );
  }
  return <Empty icon={<CalendarPlus />} title="No open activities yet" text="Be the first: post a game, a study session or a walk, and people with the same interests can ask to join." action={<ButtonLink href={createHref}>Start an activity</ButtonLink>} />;
}

/** Real members who listed this interest (same rules as search: age group, privacy, blocks). */
function PeopleInto({ interestId, label }: { interestId: string; label: string }) {
  const { data } = useSWR<SearchResults>(`/api/search?scope=people&interest=${encodeURIComponent(interestId)}`, { revalidateOnFocus: false });
  const people = data?.people.slice(0, 8) ?? [];
  if (!people.length) return null;
  return (
    <section aria-labelledby="people-into" className="mt-10">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-overline-label">Shared interest</p>
          <h2 id="people-into" className="text-title-3 font-semibold">People into {label.toLowerCase()}</h2>
        </div>
        <Link href="/friends?tab=discover" className="text-callout font-semibold text-accent hover:underline">Find more people</Link>
      </div>
      <ul className="fade-x -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 scrollbar-none sm:mx-0 sm:px-0">
        {people.map((p, i) => (
          <li key={p.id} className="reveal w-40 shrink-0" style={{ "--i": i } as React.CSSProperties}>
            <Link href={`/u/${p.nickname}`} className="surface lift press flex h-full flex-col items-center gap-2 rounded-[var(--radius-card)] p-4 text-center">
              <Avatar src={p.avatarUrl} name={p.nickname} size={56} />
              <span className="w-full truncate text-callout font-semibold">{p.displayName || p.nickname}</span>
              <span className="w-full truncate text-micro text-fg-3">@{p.nickname}{p.city ? ` · ${p.city}` : ""}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
