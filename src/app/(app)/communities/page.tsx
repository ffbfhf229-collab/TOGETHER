"use client";

import { useState } from "react";
import useSWR from "swr";
import { Hash, Plus, Search } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { PageLead } from "@/components/motion";
import { ButtonLink, Empty, ErrorState, Input, Select, Skeleton, Tabs } from "@/components/ui/core";
import { CommunityCard } from "@/components/groups";
import { useInterests } from "@/components/pickers";
import type { CommunitySummary } from "@/lib/types";

export default function CommunitiesPage() {
  const interests = useInterests();
  const [tab, setTab] = useState<"discover" | "mine">("discover");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const params = new URLSearchParams();
  if (tab === "mine") params.set("mine", "1");
  if (q.trim()) params.set("q", q.trim());
  if (category) params.set("category", category);
  const { data, error, isLoading, mutate } = useSWR<{ items: CommunitySummary[] }>(`/api/communities?${params}`, { keepPreviousData: true });
  return (
    <>
      <PageHeader width="lg" title="Communities" lead bell actions={<ButtonLink href="/communities/new" size="sm"><Plus className="size-4" /> Create</ButtonLink>} />
      <PageBody width="lg">
        <PageLead
          className="mb-6"
          image="/landing/community_hikers.webp"
          alt="Four hikers with backpacks walking a mountain trail in autumn"
          focus="center 62%"
          title="Find your crowd. Talk, plan, meet up."
          text="Channels for chatting, voice rooms for hanging out, and members who care about the same things you do."
          actions={<ButtonLink href="/communities/new" className="max-lg:hidden"><Plus className="size-4" /> Create a community</ButtonLink>}
        />
        <div className="mb-5 flex flex-wrap items-center gap-3 max-md:[&>:first-child]:basis-full">
          <Tabs value={tab} onChange={setTab} items={[{ value: "discover", label: "Discover" }, { value: "mine", label: "Joined" }]} />
          <div className="relative min-w-52 flex-1 max-md:basis-full">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[18px] -translate-y-1/2 text-fg-3" />
            <Input aria-label="Search communities" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search communities" className="pl-11" />
          </div>
          <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="max-md:flex-1 md:w-44">
            <option value="">All categories</option>
            {(interests ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
        </div>
        {isLoading && !data ? (
          <div className="grid gap-3 md:grid-cols-2">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-28 rounded-card" />)}</div>
        ) : error ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : !data?.items.length ? (
          <Empty
            icon={<Hash />}
            title={tab === "mine" ? "You haven't joined a community yet" : q || category ? "No communities match your search" : "No communities yet"}
            text="Start one for your sport, game, hobby or neighbourhood. It's free."
            action={<ButtonLink href="/communities/new">Create a community</ButtonLink>}
          />
        ) : (
          <div className="stagger grid gap-3 md:grid-cols-2">{data.items.map((c) => <CommunityCard key={c.id} c={c} />)}</div>
        )}
      </PageBody>
    </>
  );
}
