"use client";

import { useState } from "react";
import Link from "next/link";
import useSWRInfinite from "swr/infinite";
import { FileText, Search } from "lucide-react";
import { AdminPage, PromptDialog, fmtDate } from "@/components/admin";
import { Badge, Button, Card, Empty, ErrorState, Input, Select, Skeleton } from "@/components/ui/core";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";

type Row = { id: string; type: string; title: string | null; body: string; status: string; statusReason: string | null; visibility: string; createdAt: string; likes: number; comments: number; reports: number; authorIsMinor: boolean; author: { id: string; nickname: string }; thumbUrl: string | null };

export default function AdminPosts() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (status) params.set("status", status);
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<{ items: Row[]; nextOffset: number | null }>((i, prev) => (prev && prev.nextOffset === null ? null : `/api/admin/posts?${params}&offset=${i === 0 ? 0 : prev!.nextOffset}`));
  const items = data?.flatMap((p) => p.items) ?? [];
  const [remove, setRemove] = useState<Row | null>(null);
  const act = async (p: Row, action: "remove" | "restore", reason = "") => {
    try {
      await api(`/api/admin/posts/${p.id}`, { method: "PATCH", body: { action, reason } });
      toast.success(action === "remove" ? "Post removed" : "Post restored");
      setRemove(null);
      mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <AdminPage title="Posts">
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-[18px] -translate-y-1/2 text-fg-3" />
          <Input aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Text or author" className="pl-11" />
        </div>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-40">
          <option value="">All</option>
          <option value="active">Active</option>
          <option value="closed">Closed</option>
          <option value="removed">Removed</option>
        </Select>
      </div>
      {isLoading ? <Skeleton className="h-64 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !items.length ? <Empty icon={<FileText />} title="No posts" /> : (
        <Card className="divide-y divide-line">
          {items.map((p) => (
            <div key={p.id} className="flex gap-3 p-4">
              {p.thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.thumbUrl} alt="" className="size-16 shrink-0 rounded-xl object-cover" />
              ) : <span className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-3"><FileText className="size-6" /></span>}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-caption">
                  <Link href={`/admin/users/${p.author.id}`} className="font-semibold text-accent">@{p.author.nickname}</Link>
                  {p.authorIsMinor && <Badge tone="accent">teen</Badge>}
                  <Badge>{p.type.replace(/_/g, " ")}</Badge>
                  <Badge tone={p.status === "removed" ? "danger" : "neutral"}>{p.status}</Badge>
                  {p.reports > 0 && <span className="font-semibold text-danger">{p.reports} reports</span>}
                  <span className="ml-auto text-fg-3">{fmtDate(p.createdAt, true)}</span>
                </p>
                {p.title && <p className="mt-1 font-semibold">{p.title}</p>}
                <p className="mt-0.5 line-clamp-2 text-callout text-fg-2">{p.body}</p>
                {p.statusReason && <p className="mt-1 text-micro text-danger">Removed: {p.statusReason}</p>}
                <div className="mt-2 flex items-center gap-3 text-micro text-fg-3">
                  <span>{p.likes} likes · {p.comments} comments · {p.visibility}</span>
                  <Link href={`/post/${p.id}`} target="_blank" className="font-semibold text-accent">Open</Link>
                  <span className="ml-auto">
                    {p.status === "removed" ? <Button size="sm" variant="secondary" onClick={() => act(p, "restore")}>Restore</Button> : <Button size="sm" variant="ghost" className="text-danger" onClick={() => setRemove(p)}>Remove</Button>}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </Card>
      )}
      {data && data[data.length - 1]?.nextOffset !== null && <div className="mt-4 flex justify-center"><Button variant="secondary" onClick={() => setSize(size + 1)}>Load more</Button></div>}
      <PromptDialog open={!!remove} onClose={() => setRemove(null)} title="Remove post" label="Reason (the author sees this)" danger confirmLabel="Remove" onSubmit={(t) => act(remove!, "remove", t)} />
    </AdminPage>
  );
}
