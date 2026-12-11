"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Hash, Search } from "lucide-react";
import { AdminPage, PromptDialog, fmtDate } from "@/components/admin";
import { Badge, Button, Card, Empty, ErrorState, Input, Skeleton } from "@/components/ui/core";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { AGE_POLICIES, type AgePolicy } from "@/lib/constants";

type Row = { id: string; slug: string; name: string; visibility: string; agePolicy: AgePolicy; memberCount: number; status: string; statusReason: string | null; createdAt: string; owner: string | null; reports: number };

export default function AdminCommunities() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const { data, error, isLoading, mutate } = useSWR<{ items: Row[] }>(`/api/admin/communities?q=${encodeURIComponent(q.trim())}`, { keepPreviousData: true });
  const [suspend, setSuspend] = useState<Row | null>(null);
  const act = async (c: Row, action: "suspend" | "reinstate", reason = "") => {
    try {
      await api("/api/admin/communities", { method: "PATCH", body: { id: c.id, action, reason } });
      toast.success("Done");
      setSuspend(null);
      mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <AdminPage title="Communities" subtitle="Most reported first">
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[18px] -translate-y-1/2 text-fg-3" />
        <Input aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Community name" className="pl-11" />
      </div>
      {isLoading && !data ? <Skeleton className="h-64 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !data?.items.length ? <Empty icon={<Hash />} title="No communities" /> : (
        <Card className="divide-y divide-line">
          {data.items.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link href={`/communities/${c.slug}`} target="_blank" className="font-semibold hover:underline">{c.name}</Link>
                <p className="text-caption text-fg-3">{c.visibility} · {AGE_POLICIES[c.agePolicy]?.label ?? c.agePolicy} · {c.memberCount} members · owner {c.owner ?? "—"} · since {fmtDate(c.createdAt)}</p>
                {c.statusReason && <p className="text-micro text-danger">{c.statusReason}</p>}
              </div>
              {c.reports > 0 && <Badge tone="danger">{c.reports} open reports</Badge>}
              <Badge tone={c.status === "active" ? "success" : "danger"}>{c.status}</Badge>
              {c.status === "active" ? <Button size="sm" variant="ghost" className="text-danger" onClick={() => setSuspend(c)}>Suspend</Button> : <Button size="sm" variant="secondary" onClick={() => act(c, "reinstate")}>Reinstate</Button>}
            </div>
          ))}
        </Card>
      )}
      <PromptDialog open={!!suspend} onClose={() => setSuspend(null)} title="Suspend community" label="Reason (the owner sees this)" danger confirmLabel="Suspend" onSubmit={(t) => act(suspend!, "suspend", t)} />
    </AdminPage>
  );
}
