"use client";

import { useState } from "react";
import Link from "next/link";
import useSWRInfinite from "swr/infinite";
import { CheckCircle2, LifeBuoy, RotateCcw } from "lucide-react";
import { AdminPage, PromptDialog, fmtDate } from "@/components/admin";
import { Badge, Button, Card, Empty, ErrorState, Skeleton, Tabs } from "@/components/ui/core";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { SUPPORT_CATEGORIES } from "@/lib/constants";

type Request = {
  id: string; category: keyof typeof SUPPORT_CATEGORIES; message: string; page: string; userAgent: string; status: "open" | "resolved"; staffNote: string;
  createdAt: string; resolvedAt: string | null; member: { nickname: string; email: string | null } | null; resolver: string | null;
};

export default function AdminSupport() {
  const toast = useToast();
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [resolve, setResolve] = useState<Request | null>(null);
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<{ items: Request[]; nextOffset: number | null }>((i, prev) =>
    prev && prev.nextOffset === null ? null : `/api/admin/support?status=${status}&offset=${i === 0 ? 0 : prev!.nextOffset}`,
  );
  const items = data?.flatMap((p) => p.items) ?? [];
  const set = async (r: Request, next: "open" | "resolved", note = "") => {
    try {
      await api("/api/admin/support", { method: "PATCH", body: { id: r.id, status: next, note } });
      toast.success(next === "resolved" ? "Marked as resolved" : "Reopened");
      setResolve(null);
      void mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <AdminPage title="Support" subtitle="Problems reported from Settings → Help, oldest first">
      <Tabs value={status} onChange={setStatus} className="mb-4" items={[{ value: "open", label: "Open" }, { value: "resolved", label: "Resolved" }]} />
      {isLoading ? <Skeleton className="h-64 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !items.length ? (
        <Empty icon={<LifeBuoy />} title={status === "open" ? "No open problem reports" : "Nothing resolved yet"} />
      ) : (
        <div className="space-y-3">
          {items.map((r) => (
            <Card key={r.id} className="p-4">
              <div className="flex flex-wrap items-center gap-2 text-caption">
                <Badge tone="accent">{SUPPORT_CATEGORIES[r.category] ?? r.category}</Badge>
                <span className="text-fg-3">{fmtDate(r.createdAt, true)}</span>
                {r.member ? (
                  <span className="text-fg-2">
                    from <Link href={`/u/${r.member.nickname}`} className="font-semibold text-accent hover:underline">{r.member.nickname}</Link>
                    {r.member.email && <> · <a href={`mailto:${r.member.email}`} className="hover:underline">{r.member.email}</a></>}
                  </span>
                ) : <span className="text-fg-3">deleted account</span>}
                <span className="ml-auto">
                  {r.status === "open" ? (
                    <Button size="sm" onClick={() => setResolve(r)}><CheckCircle2 className="size-4" /> Resolve</Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => set(r, "open", r.staffNote)}><RotateCcw className="size-4" /> Reopen</Button>
                  )}
                </span>
              </div>
              <p className="mt-3 text-body break-words whitespace-pre-wrap">{r.message}</p>
              <p className="mt-2 text-micro break-all text-fg-3">{r.page && <>Page: {r.page} · </>}{r.userAgent}</p>
              {r.status === "resolved" && (
                <p className="mt-2 rounded-xl bg-surface-2 px-3 py-2 text-caption text-fg-2">
                  Resolved {r.resolvedAt ? fmtDate(r.resolvedAt, true) : ""}{r.resolver ? ` by ${r.resolver}` : ""}{r.staffNote ? `: ${r.staffNote}` : ""}
                </p>
              )}
            </Card>
          ))}
        </div>
      )}
      {data && data[data.length - 1]?.nextOffset !== null && <div className="mt-4 flex justify-center"><Button variant="secondary" onClick={() => setSize(size + 1)}>Load more</Button></div>}
      <PromptDialog
        open={!!resolve}
        onClose={() => setResolve(null)}
        title="Resolve problem report"
        label="Note for the member (optional, shown in their Help tab)"
        confirmLabel="Resolve"
        required={false}
        onSubmit={async (note) => {
          if (resolve) await set(resolve, "resolved", note);
        }}
      />
    </AdminPage>
  );
}
