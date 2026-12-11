"use client";

import { useState } from "react";
import useSWRInfinite from "swr/infinite";
import { ScrollText } from "lucide-react";
import { AdminPage, fmtDate } from "@/components/admin";
import { Button, Card, Empty, ErrorState, Input, Notice, Skeleton } from "@/components/ui/core";
import { useUser } from "@/components/providers";

type Row = { id: string; action: string; targetType: string | null; targetId: string | null; details: unknown; createdAt: string; actor: string };

export default function AdminAudit() {
  const me = useUser();
  const [action, setAction] = useState("");
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<{ items: Row[]; nextOffset: number | null }>((i, prev) =>
    me.role !== "admin" || (prev && prev.nextOffset === null) ? null : `/api/admin/audit?action=${encodeURIComponent(action.trim())}&offset=${i === 0 ? 0 : prev!.nextOffset}`,
  );
  const items = data?.flatMap((p) => p.items) ?? [];
  if (me.role !== "admin") return <AdminPage title="Audit log"><Notice tone="warning">Administrators only.</Notice></AdminPage>;
  return (
    <AdminPage title="Audit log" subtitle="Every staff action and sensitive account event">
      <Input aria-label="Filter" value={action} onChange={(e) => setAction(e.target.value)} placeholder="Filter by action prefix, e.g. admin.user" className="mb-4" />
      {isLoading ? <Skeleton className="h-64 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !items.length ? <Empty icon={<ScrollText />} title="No entries" /> : (
        <Card className="divide-y divide-line text-caption">
          {items.map((r) => (
            <details key={r.id} className="group px-4 py-2.5">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1">
                <span className="w-40 shrink-0 text-fg-3">{fmtDate(r.createdAt, true)}</span>
                <span className="font-mono font-semibold">{r.action}</span>
                <span className="text-fg-2">{r.targetType ? `${r.targetType}:${r.targetId?.slice(0, 12)}` : ""}</span>
                <span className="ml-auto text-fg-3">{r.actor}</span>
              </summary>
              <pre className="mt-2 overflow-x-auto rounded-xl bg-surface-2 p-3 font-mono text-micro">{JSON.stringify(r.details ?? {}, null, 2)}</pre>
            </details>
          ))}
        </Card>
      )}
      {data && data[data.length - 1]?.nextOffset !== null && <div className="mt-4 flex justify-center"><Button variant="secondary" onClick={() => setSize(size + 1)}>Load more</Button></div>}
    </AdminPage>
  );
}
