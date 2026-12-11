"use client";

import { useState } from "react";
import useSWR from "swr";
import { CreditCard, MoreHorizontal } from "lucide-react";
import { AdminPage, Td, Th, fmtDate } from "@/components/admin";
import { Badge, Button, Card, Empty, ErrorState, Notice, Select, SectionTitle, Skeleton } from "@/components/ui/core";
import { Confirm, Menu } from "@/components/ui/overlay";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { formatEuro } from "@/lib/constants";

type Sub = { id: string; plan: string; source: string; status: string; current_period_end: string | null; cancel_at_period_end: boolean; created_at: string; stripe_subscription_id: string | null; note: string | null; nickname: string | null; email: string | null; club_name: string | null };
type Pay = { id: string; kind: string; plan: string | null; amount_cents: number; currency: string; status: string; description: string; created_at: string; nickname: string | null };

export default function AdminSubscriptions() {
  const me = useUser();
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState("");
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (plan) params.set("plan", plan);
  const { data, error, isLoading, mutate } = useSWR<{ subscriptions: Sub[]; payments: Pay[] }>(me.role === "admin" ? `/api/admin/subscriptions?${params}` : null);
  const [confirm, setConfirm] = useState<{ s: Sub; action: "cancel_now" | "cancel_at_period_end" } | null>(null);
  const act = async (s: Sub, action: string) => {
    try {
      await api("/api/admin/subscriptions", { method: "PATCH", body: { id: s.id, action } });
      toast.success("Updated from Stripe");
      setConfirm(null);
      mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  if (me.role !== "admin") return <AdminPage title="Subscriptions"><Notice tone="warning">Administrators only.</Notice></AdminPage>;
  return (
    <AdminPage title="Subscriptions">
      <div className="mb-4 flex flex-wrap gap-3">
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-44">
          <option value="">All statuses</option>
          {["active", "trialing", "past_due", "canceled", "incomplete", "unpaid"].map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
        <Select aria-label="Plan" value={plan} onChange={(e) => setPlan(e.target.value)} className="w-40">
          <option value="">All plans</option>
          <option value="plus">Plus</option>
          <option value="master">Master</option>
          <option value="club">Club</option>
        </Select>
      </div>
      {isLoading ? <Skeleton className="h-64 rounded-card" /> : error || !data ? <ErrorState error={error} retry={() => mutate()} /> : (
        <div className="space-y-6">
          {!data.subscriptions.length ? <Empty icon={<CreditCard />} title="No subscriptions" /> : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-callout">
                <thead className="border-b border-line"><tr><Th>Member</Th><Th>Plan</Th><Th>Source</Th><Th>Status</Th><Th>Period end</Th><Th>Started</Th><Th /></tr></thead>
                <tbody className="divide-y divide-line">
                  {data.subscriptions.map((s) => (
                    <tr key={s.id}>
                      <Td><span className="font-semibold">{s.nickname ?? "(deleted)"}</span><span className="block text-micro text-fg-3">{s.email}</span></Td>
                      <Td className="capitalize">{s.plan}{s.club_name && <span className="block text-micro text-fg-3 normal-case">{s.club_name}</span>}</Td>
                      <Td>{s.source === "admin_grant" ? "granted" : s.source}</Td>
                      <Td><Badge tone={s.status === "active" || s.status === "trialing" ? "success" : s.status === "past_due" ? "warning" : "neutral"}>{s.status}</Badge>{s.cancel_at_period_end && <span className="block text-micro text-fg-3">ends at period end</span>}</Td>
                      <Td>{fmtDate(s.current_period_end)}</Td>
                      <Td>{fmtDate(s.created_at)}</Td>
                      <Td className="text-right">
                        {s.source === "stripe" && (
                          <Menu
                            trigger={(p) => <Button {...p} size="icon" variant="ghost" aria-label="Actions"><MoreHorizontal className="size-4" /></Button>}
                            items={[
                              { label: "Refresh from Stripe", onSelect: () => act(s, "resync") },
                              { label: "Cancel at period end", onSelect: () => setConfirm({ s, action: "cancel_at_period_end" }), hidden: s.cancel_at_period_end || s.status === "canceled" },
                              { label: "Cancel now", onSelect: () => setConfirm({ s, action: "cancel_now" }), danger: true, hidden: s.status === "canceled" },
                            ]}
                          />
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          <div>
            <SectionTitle>Latest payments</SectionTitle>
            {!data.payments.length ? <p className="text-callout text-fg-2">No payments yet.</p> : (
              <Card className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-callout">
                  <thead className="border-b border-line"><tr><Th>Date</Th><Th>Member</Th><Th>Description</Th><Th>Status</Th><Th className="text-right">Amount</Th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.payments.map((p) => (
                      <tr key={p.id}>
                        <Td>{fmtDate(p.created_at)}</Td>
                        <Td>{p.nickname ?? "(deleted)"}</Td>
                        <Td>{p.description}</Td>
                        <Td><Badge tone={p.status === "paid" ? "success" : p.status === "failed" ? "danger" : "neutral"}>{p.status}</Badge></Td>
                        <Td className="text-right font-semibold tabular-nums">{formatEuro(p.amount_cents)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
          </div>
        </div>
      )}
      <Confirm
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm?.action === "cancel_now" ? "Cancel immediately?" : "Cancel at period end?"}
        text={confirm?.action === "cancel_now" ? "The plan ends right now in Stripe. Refunds are handled in the Stripe dashboard." : "The member keeps the plan until the end of the paid period."}
        confirmLabel="Cancel subscription"
        danger
        onConfirm={() => confirm && act(confirm.s, confirm.action)}
      />
    </AdminPage>
  );
}
