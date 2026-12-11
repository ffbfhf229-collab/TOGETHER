"use client";

import { useState } from "react";
import Link from "next/link";
import useSWRInfinite from "swr/infinite";
import { AlertTriangle, CheckCircle2, ExternalLink, Flag } from "lucide-react";
import { AdminPage, PromptDialog, fmtDate } from "@/components/admin";
import { Badge, Button, Card, Empty, ErrorState, Select, Skeleton, Tabs } from "@/components/ui/core";
import { Menu } from "@/components/ui/overlay";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { REPORT_REASONS } from "@/lib/constants";

type Report = {
  id: string; targetType: string; targetId: string; reason: string; details: string; priority: number; status: string; resolution: string | null;
  createdAt: string; handledAt: string | null; reporter: string; handler: string | null; reportsOnTarget: number;
  targetUser: { id: string; nickname: string | null; isMinor: boolean | null } | null;
  preview: { label: string; text: string; url: string | null; status: string; mediaUrl: string | null } | null;
};
type Action = "review" | "dismiss" | "resolve" | "remove_content" | "suspend_user" | "ban_user";

export default function AdminReports() {
  const toast = useToast();
  const [status, setStatus] = useState("queue");
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<{ items: Report[]; nextOffset: number | null }>((i, prev) => (prev && prev.nextOffset === null ? null : `/api/admin/reports?status=${status}&offset=${i === 0 ? 0 : prev!.nextOffset}`));
  const items = data?.flatMap((p) => p.items) ?? [];
  const [prompt, setPrompt] = useState<{ r: Report; action: Action } | null>(null);
  const [days, setDays] = useState(7);
  const run = async (r: Report, action: Action, note = "") => {
    try {
      await api(`/api/admin/reports/${r.id}`, { method: "PATCH", body: { action, note, days } });
      toast.success("Done");
      setPrompt(null);
      mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <AdminPage title="Reports" subtitle="Urgent first, then oldest">
      <Tabs value={status} onChange={setStatus} className="mb-4" items={[{ value: "queue", label: "Open" }, { value: "resolved", label: "Resolved" }, { value: "dismissed", label: "Dismissed" }]} />
      {isLoading ? <Skeleton className="h-64 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !items.length ? (
        <Empty icon={<CheckCircle2 />} title={status === "queue" ? "Queue is empty" : "Nothing here"} text={status === "queue" ? "All reports are handled. Nice work." : undefined} />
      ) : (
        <div className="space-y-3">
          {items.map((r) => (
            <Card key={r.id} className="p-4">
              <div className="flex flex-wrap items-center gap-2">
                {r.priority === 0 && <Badge tone="danger"><AlertTriangle className="size-3" />Urgent</Badge>}
                <Badge tone="warning">{REPORT_REASONS[r.reason as keyof typeof REPORT_REASONS] ?? r.reason}</Badge>
                <Badge>{r.targetType}</Badge>
                {r.targetUser?.isMinor && <Badge tone="accent">Teen account</Badge>}
                {r.reportsOnTarget > 1 && <span className="text-micro font-semibold text-danger">{r.reportsOnTarget} reports on this</span>}
                <span className="ml-auto text-micro text-fg-3">{fmtDate(r.createdAt, true)} · by {r.reporter}</span>
              </div>
              {r.details && <p className="mt-2 text-callout text-fg-2">&ldquo;{r.details}&rdquo;</p>}
              {r.preview ? (
                <div className="mt-3 flex gap-3 rounded-2xl bg-surface-2 p-3">
                  {r.preview.mediaUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.preview.mediaUrl} alt="" className="size-20 shrink-0 rounded-xl object-cover" />
                  )}
                  <div className="min-w-0 flex-1 text-callout">
                    <p className="flex items-center gap-2 font-semibold">{r.preview.label}<Badge tone={r.preview.status === "removed" || r.preview.status === "deleted" ? "danger" : "neutral"}>{r.preview.status}</Badge></p>
                    <p className="mt-1 line-clamp-4 break-words whitespace-pre-wrap text-fg-2">{r.preview.text || "—"}</p>
                    {r.preview.url && <Link href={r.preview.url} target="_blank" className="mt-1 inline-flex items-center gap-1 text-caption font-semibold text-accent">Open <ExternalLink className="size-3.5" /></Link>}
                  </div>
                </div>
              ) : <p className="mt-3 text-caption text-fg-3">The reported content no longer exists.</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {r.targetUser && <Link href={`/admin/users/${r.targetUser.id}`} className="text-caption font-semibold text-accent">@{r.targetUser.nickname ?? "member"} →</Link>}
                {r.status === "open" || r.status === "reviewing" ? (
                  <div className="ml-auto flex flex-wrap gap-2">
                    {r.status === "open" && <Button size="sm" variant="ghost" onClick={() => run(r, "review")}>Mark reviewing</Button>}
                    <Button size="sm" variant="secondary" onClick={() => run(r, "dismiss")}>No violation</Button>
                    {r.targetType !== "user" && <Button size="sm" variant="secondary" onClick={() => setPrompt({ r, action: "remove_content" })}>Remove content</Button>}
                    <Menu
                      trigger={(p) => <Button {...p} size="sm" variant="danger"><Flag className="size-4" /> Act on member</Button>}
                      items={[
                        { label: "Resolve (handled elsewhere)", onSelect: () => setPrompt({ r, action: "resolve" }) },
                        { label: "Suspend member", onSelect: () => setPrompt({ r, action: "suspend_user" }), hidden: !r.targetUser },
                        { label: "Ban member", onSelect: () => setPrompt({ r, action: "ban_user" }), danger: true, hidden: !r.targetUser },
                      ]}
                    />
                  </div>
                ) : (
                  <span className="ml-auto text-micro text-fg-3">{r.status} by {r.handler ?? "—"} · {fmtDate(r.handledAt, true)}{r.resolution ? ` · ${r.resolution}` : ""}</span>
                )}
              </div>
            </Card>
          ))}
          {data && data[data.length - 1]?.nextOffset !== null && <div className="flex justify-center"><Button variant="secondary" onClick={() => setSize(size + 1)}>Load more</Button></div>}
        </div>
      )}
      <PromptDialog
        open={!!prompt}
        onClose={() => setPrompt(null)}
        title={prompt?.action === "remove_content" ? "Remove content" : prompt?.action === "suspend_user" ? "Suspend member" : prompt?.action === "ban_user" ? "Ban member" : "Resolve report"}
        label={prompt?.action === "resolve" ? "Note (internal)" : "Reason (the member sees this)"}
        required={prompt?.action !== "resolve"}
        danger={prompt?.action !== "resolve"}
        confirmLabel={prompt?.action === "ban_user" ? "Ban" : "Confirm"}
        onSubmit={(t) => run(prompt!.r, prompt!.action, t)}
      >
        {prompt?.action === "suspend_user" && (
          <Select label="Duration" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
            {[1, 3, 7, 14, 30, 90].map((d) => <option key={d} value={d}>{d} day{d > 1 ? "s" : ""}</option>)}
          </Select>
        )}
        {(prompt?.action === "suspend_user" || prompt?.action === "ban_user") && prompt.r.targetType !== "user" && <p className="mt-2 text-caption text-fg-3">The reported content is removed as well.</p>}
      </PromptDialog>
    </AdminPage>
  );
}
