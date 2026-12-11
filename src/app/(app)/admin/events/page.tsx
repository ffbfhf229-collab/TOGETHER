"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { CalendarCheck2, ExternalLink } from "lucide-react";
import { AdminPage, PromptDialog, fmtDate } from "@/components/admin";
import { Badge, Button, Card, Empty, ErrorState, Skeleton, Tabs } from "@/components/ui/core";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";

type Row = { id: string; title: string; startsAt: string; venueName: string; address: string | null; venueStatus: string; city: string; status: string; participants: number; creator: string | null; club: { name: string; slug: string; officialAddress: string } | null; community: string | null };

export default function AdminEvents() {
  const toast = useToast();
  const [status, setStatus] = useState("venue_queue");
  const { data, error, isLoading, mutate } = useSWR<{ items: Row[] }>(`/api/admin/events?status=${status}`);
  const [prompt, setPrompt] = useState<{ e: Row; action: "reject_venue" | "remove" } | null>(null);
  const act = async (e: Row, action: string, reason = "") => {
    try {
      await api(`/api/admin/events/${e.id}`, { method: "PATCH", body: { action, reason } });
      toast.success("Done");
      setPrompt(null);
      mutate();
    } catch (err) {
      toast.error(err);
    }
  };
  return (
    <AdminPage title="Venues & events" subtitle="Addresses are only shown after approval">
      <Tabs value={status} onChange={setStatus} className="mb-4" items={[{ value: "venue_queue", label: "Venues to approve" }, { value: "removed", label: "Removed" }, { value: "all", label: "All" }]} />
      {isLoading ? <Skeleton className="h-64 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !data?.items.length ? <Empty icon={<CalendarCheck2 />} title="Nothing to review" /> : (
        <div className="space-y-3">
          {data.items.map((e) => (
            <Card key={e.id} className="p-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">{e.title}</p>
                <Badge>{e.status}</Badge>
                <Badge tone={e.venueStatus === "pending" ? "warning" : e.venueStatus === "rejected" ? "danger" : "neutral"}>venue {e.venueStatus}</Badge>
                <Link href={`/events/${e.id}`} target="_blank" className="ml-auto inline-flex items-center gap-1 text-caption font-semibold text-accent">Open <ExternalLink className="size-3.5" /></Link>
              </div>
              <p className="mt-1 text-caption text-fg-3">{fmtDate(e.startsAt, true)} · {e.club ? `Club ${e.club.name}` : `Community ${e.community}`} · by {e.creator ?? "—"} · {e.participants} registered</p>
              <div className="mt-3 grid gap-2 text-callout sm:grid-cols-2">
                <div className="rounded-xl bg-surface-2 p-3"><p className="text-micro text-fg-3">Requested venue</p><p className="font-semibold">{e.venueName}</p><p>{e.address ?? "—"}, {e.city}</p></div>
                {e.club && <div className="rounded-xl bg-surface-2 p-3"><p className="text-micro text-fg-3">Club&apos;s verified address</p><p>{e.club.officialAddress}</p></div>}
              </div>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                {e.venueStatus === "pending" && e.club && (
                  <>
                    <Button size="sm" onClick={() => act(e, "approve_venue")}>Approve venue</Button>
                    <Button size="sm" variant="secondary" onClick={() => setPrompt({ e, action: "reject_venue" })}>Reject venue</Button>
                  </>
                )}
                {e.status === "removed" ? <Button size="sm" variant="secondary" onClick={() => act(e, "restore")}>Restore</Button> : <Button size="sm" variant="danger" onClick={() => setPrompt({ e, action: "remove" })}>Remove event</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
      <PromptDialog open={!!prompt} onClose={() => setPrompt(null)} title={prompt?.action === "remove" ? "Remove event" : "Reject venue"} label="Reason (the organiser sees this)" danger confirmLabel="Confirm" onSubmit={(t) => act(prompt!.e, prompt!.action, t)} />
    </AdminPage>
  );
}
