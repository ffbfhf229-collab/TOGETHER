"use client";

import { useState } from "react";
import useSWR from "swr";
import { BadgeCheck, Plus, Search, ShieldCheck } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { HeroBand } from "@/components/motion";
import { ButtonLink, Empty, ErrorState, Input, Select, Skeleton, Tabs } from "@/components/ui/core";
import { ClubCard, ExploreNav } from "@/components/groups";
import { useInterests } from "@/components/pickers";
import { useUser } from "@/components/providers";
import type { ClubSummary } from "@/lib/types";

export default function ClubsPage() {
  const me = useUser();
  const interests = useInterests();
  const [tab, setTab] = useState<"discover" | "mine">("discover");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [city, setCity] = useState("");
  const [sort, setSort] = useState<"" | "new">("");
  const params = new URLSearchParams();
  if (tab === "mine") params.set("mine", "1");
  if (q.trim()) params.set("q", q.trim());
  if (category) params.set("category", category);
  if (city.trim()) params.set("city", city.trim());
  if (sort && tab === "discover") params.set("sort", sort);
  const { data, error, isLoading, mutate } = useSWR<{ items: ClubSummary[] }>(`/api/clubs?${params}`, { keepPreviousData: true });
  return (
    <>
      <PageHeader title="Clubs" subtitle="Verified local clubs and organisations" bell actions={!me.isMinor ? <ButtonLink href="/clubs/apply" size="sm"><Plus className="size-4" /> Register<span className="max-sm:hidden"> a club</span></ButtonLink> : undefined} />
      <PageBody width="lg">
        <HeroBand
          compact
          className="mb-6"
          image="/landing/club_music_band.webp"
          alt="A band playing together: a bass player in front, a guitarist and a drummer behind"
          eyebrow="Clubs"
          title="Real clubs, near you."
          accent="Checked before they're listed."
          text="Sports teams, music schools, studios and associations. Each one is reviewed by our team before it appears here."
        />
        <ExploreNav />
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <Tabs value={tab} onChange={setTab} items={[{ value: "discover", label: "Discover" }, { value: "mine", label: "My clubs" }]} />
          <div className="relative min-w-52 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[18px] -translate-y-1/2 text-fg-3" />
            <Input aria-label="Search clubs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clubs" className="pl-11" />
          </div>
          <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="w-44">
            <option value="">All categories</option>
            {(interests ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
          <Input aria-label="City" value={city} onChange={(e) => setCity(e.target.value)} placeholder="City" className="w-36" />
          {tab === "discover" && (
            <Select aria-label="Sort clubs" value={sort} onChange={(e) => setSort(e.target.value as "" | "new")} className="w-44">
              <option value="">Recommended</option>
              <option value="new">Newly verified</option>
            </Select>
          )}
        </div>
        {isLoading && !data ? (
          <div role="status" aria-label="Loading clubs" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-64 rounded-[var(--radius-card)]" />)}</div>
        ) : error ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : !data?.items.length ? (
          tab === "mine" ? (
            <Empty icon={<ShieldCheck />} title="You haven't joined a club yet" text="Join a verified club to see its events and announcements first." />
          ) : (
            <Empty
              icon={<BadgeCheck />}
              title={q || category || city ? "No clubs match your search" : "No verified clubs here yet"}
              text={me.isMinor ? "Ask your coach or club to register on TOGETHER." : "Run a club or organisation? Register it and get verified."}
              action={!me.isMinor ? <ButtonLink href="/clubs/apply">Register a club</ButtonLink> : undefined}
            />
          )
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.items.map((c) => <ClubCard key={c.id} club={c} />)}</div>
        )}
        <p className="mt-8 flex items-center justify-center gap-2 text-center text-caption text-fg-3"><BadgeCheck className="size-4 shrink-0 text-accent" /> Every club is checked by the TOGETHER team with official documents before it appears here.</p>
      </PageBody>
    </>
  );
}
