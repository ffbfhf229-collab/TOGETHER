"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { BadgeCheck, Search } from "lucide-react";
import { AdminPage, fmtDate } from "@/components/admin";
import { Avatar, Badge, Card, Empty, ErrorState, Input, Skeleton, Tabs } from "@/components/ui/core";
import { ClubStatusBadge } from "@/components/groups";
import type { ClubStatus } from "@/lib/constants";

type Row = { id: string; slug: string; name: string; city: string; countryCode: string; status: ClubStatus; planActive: boolean; createdAt: string; logoUrl: string | null; organizationName: string; memberCount: number; owner: string | null; verificationStatus: string | null; submittedAt: string | null };

export default function AdminClubs() {
  const [status, setStatus] = useState("queue");
  const [q, setQ] = useState("");
  const { data, error, isLoading, mutate } = useSWR<{ items: Row[] }>(`/api/admin/clubs?status=${status}&q=${encodeURIComponent(q.trim())}`, { keepPreviousData: true });
  return (
    <AdminPage title="Clubs" subtitle="Verification queue: oldest first">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={setStatus} items={[{ value: "queue", label: "To review" }, { value: "verified", label: "Verified" }, { value: "rejected", label: "Rejected" }, { value: "suspended", label: "Suspended" }, { value: "all", label: "All" }]} />
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[18px] -translate-y-1/2 text-fg-3" />
          <Input aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Club, organisation or city" className="pl-11" />
        </div>
      </div>
      {isLoading && !data ? <Skeleton className="h-64 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !data?.items.length ? <Empty icon={<BadgeCheck />} title={status === "queue" ? "No clubs waiting" : "No clubs"} /> : (
        <Card className="divide-y divide-line">
          {data.items.map((c) => (
            <Link key={c.id} href={`/admin/clubs/${c.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-surface-2/50">
              <Avatar src={c.logoUrl} name={c.name} size={42} className="rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{c.name}</p>
                <p className="truncate text-caption text-fg-3">{c.organizationName} · {c.city}, {c.countryCode} · owner {c.owner ?? "—"} · {c.memberCount} members</p>
              </div>
              {c.planActive && <Badge tone="success">Plan active</Badge>}
              <ClubStatusBadge status={c.status} />
              <span className="w-28 text-right text-micro text-fg-3">{fmtDate(c.submittedAt ?? c.createdAt)}</span>
            </Link>
          ))}
        </Card>
      )}
    </AdminPage>
  );
}
