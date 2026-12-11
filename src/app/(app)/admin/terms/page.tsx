"use client";

import { useState } from "react";
import useSWR from "swr";
import { Plus, Trash2 } from "lucide-react";
import { AdminPage, Td, Th, fmtDate } from "@/components/admin";
import { Badge, Button, Card, ErrorState, Input, Notice, Select, Skeleton } from "@/components/ui/core";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";

type Term = { id: string; term: string; action: "block" | "flag"; category: string; createdAt: string };
const CATEGORIES = ["child_safety", "off_platform", "scam", "hate", "violence", "spam", "other"];

export default function AdminTerms() {
  const me = useUser();
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<{ items: Term[] }>("/api/admin/moderation-terms");
  const [f, setF] = useState({ term: "", action: "flag", category: "spam" });
  const isAdmin = me.role === "admin";
  return (
    <AdminPage title="Filter terms" subtitle="Words and phrases the text filter blocks or flags for review">
      <Notice className="mb-4">&quot;Block&quot; stops the text from being posted. &quot;Flag&quot; lets it through and opens a report for the team. Built-in protections (contact details for teens, links, etc.) always apply.</Notice>
      {isAdmin && (
        <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-[1fr_140px_170px_auto] sm:items-end">
          <Input label="Term" value={f.term} onChange={(e) => setF({ ...f, term: e.target.value })} maxLength={80} />
          <Select label="Action" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}><option value="flag">Flag</option><option value="block">Block</option></Select>
          <Select label="Category" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{c.replace("_", " ")}</option>)}</Select>
          <Button
            disabled={f.term.trim().length < 2}
            onClick={async () => {
              try {
                await api("/api/admin/moderation-terms", { body: { ...f, term: f.term.trim() } });
                setF({ ...f, term: "" });
                mutate();
              } catch (e) {
                toast.error(e);
              }
            }}
          >
            <Plus className="size-4" /> Add
          </Button>
        </Card>
      )}
      {isLoading ? <Skeleton className="h-48 rounded-card" /> : error || !data ? <ErrorState error={error} retry={() => mutate()} /> : !data.items.length ? <p className="text-callout text-fg-2">No custom terms yet.</p> : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-callout">
            <thead className="border-b border-line"><tr><Th>Term</Th><Th>Action</Th><Th>Category</Th><Th>Added</Th><Th /></tr></thead>
            <tbody className="divide-y divide-line">
              {data.items.map((t) => (
                <tr key={t.id}>
                  <Td className="font-mono">{t.term}</Td>
                  <Td><Badge tone={t.action === "block" ? "danger" : "warning"}>{t.action}</Badge></Td>
                  <Td>{t.category.replace("_", " ")}</Td>
                  <Td>{fmtDate(t.createdAt)}</Td>
                  <Td className="text-right">
                    {isAdmin && (
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${t.term}`}
                        onClick={async () => {
                          try {
                            await api("/api/admin/moderation-terms", { method: "DELETE", body: { id: t.id } });
                            mutate();
                          } catch (e) {
                            toast.error(e);
                          }
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </AdminPage>
  );
}
