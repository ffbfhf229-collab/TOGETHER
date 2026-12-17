"use client";

import { useState } from "react";
import useSWR from "swr";
import { CreditCard, MoreHorizontal } from "lucide-react";
import { AdminPage, StatTile, Td, Th, fmtDate } from "@/components/admin";
import { Badge, Button, Card, Empty, ErrorState, Notice, Select, SectionTitle, Skeleton } from "@/components/ui/core";
import { Confirm, Menu } from "@/components/ui/overlay";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { formatEuro, planName } from "@/lib/constants";

type Sub = { id: string; plan: string; source: string; status: string; interval: "month" | "year" | null; current_period_end: string | null; cancel_at_period_end: boolean; created_at: string; stripe_subscription_id: string | null; note: string | null; nickname: string | null; email: string | null; member_plan: string | null; has_customer: boolean; club_name: string | null };
type Pay = { id: string; kind: string; plan: string | null; amount_cents: number; refunded_cents: number; currency: string; status: string; description: string; created_at: string; nickname: string | null };
type PlanConfig = { configured: boolean; monthly: boolean; yearly: boolean };
type Data = {
  config: { stripeKey: boolean; mode: "live" | "test" | null; webhooks: boolean; premium: PlanConfig; club: PlanConfig };
  overview: { premium: number; club: number; legacy: number; past_due: number; canceling: number; granted: number };
  revenue: { net_30d: number; net_total: number; refunded_30d: number; failed_30d: number; premium_total: number; club_total: number; promotion_total: number };
  webhook: {
    events: { id: string; type: string; object_id: string | null; outcome: string; livemode: boolean | null; processed_at: string }[];
    failures: { id: string; type: string; object_id: string | null; error: string; attempts: number; last_failed_at: string }[];
    last24h: number;
  };
  subscriptions: Sub[];
  payments: Pay[];
};

const onSale = (c: PlanConfig) => (!c.configured ? "Not configured" : c.monthly || c.yearly ? [c.monthly && "monthly", c.yearly && "yearly"].filter(Boolean).join(" + ") : "Configured, price not confirmed");

export default function AdminSubscriptions() {
  const me = useUser();
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState("");
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (plan) params.set("plan", plan);
  const { data, error, isLoading, mutate } = useSWR<Data>(me.role === "admin" ? `/api/admin/subscriptions?${params}` : null);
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
          <option value="premium">TOGETHER PREMIUM</option>
          <option value="club">TOGETHER CLUB</option>
          <option value="plus">Plus (earlier)</option>
          <option value="master">Master (earlier)</option>
        </Select>
      </div>
      {isLoading ? <Skeleton className="h-64 rounded-card" /> : error || !data ? <ErrorState error={error} retry={() => mutate()} /> : (
        <div className="space-y-6">
          <section aria-label="Overview" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label="TOGETHER PREMIUM" value={data.overview.premium} hint={data.overview.legacy ? `+ ${data.overview.legacy} earlier Plus/Master` : undefined} />
            <StatTile label="TOGETHER CLUB" value={data.overview.club} />
            <StatTile label="Past due" value={data.overview.past_due} tone={data.overview.past_due ? "warning" : undefined} hint={`${data.revenue.failed_30d} failed payments (30 days)`} />
            <StatTile label="Ending at period end" value={data.overview.canceling} hint={data.overview.granted ? `${data.overview.granted} granted by the team` : undefined} />
            <StatTile label="Revenue, net (30 days)" value={formatEuro(data.revenue.net_30d)} hint={data.revenue.refunded_30d ? `${formatEuro(data.revenue.refunded_30d)} refunded` : undefined} />
            <StatTile label="Revenue, net (all time)" value={formatEuro(data.revenue.net_total)} />
            <StatTile label="Premium / Club (all time)" value={`${formatEuro(data.revenue.premium_total)} / ${formatEuro(data.revenue.club_total)}`} />
            <StatTile label="Promotions (all time)" value={formatEuro(data.revenue.promotion_total)} />
          </section>

          <Card>
            <SectionTitle>Stripe</SectionTitle>
            <dl className="grid gap-x-8 gap-y-2 text-callout sm:grid-cols-2">
              <div className="flex justify-between gap-3"><dt className="text-fg-2">API key</dt><dd className="font-semibold">{data.config.stripeKey ? `Set (${data.config.mode} mode)` : "Not set: everyone is on Free"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-fg-2">Webhook secret</dt><dd className="font-semibold">{data.config.webhooks ? "Set" : "Not set"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-fg-2">TOGETHER PREMIUM on sale</dt><dd className="font-semibold">{onSale(data.config.premium)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-fg-2">TOGETHER CLUB on sale</dt><dd className="font-semibold">{onSale(data.config.club)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-fg-2">Webhook events (24 h)</dt><dd className="font-semibold tabular-nums">{data.webhook.last24h}</dd></div>
            </dl>
            {data.webhook.failures.length > 0 && (
              <Notice tone="warning" className="mt-4">
                <p className="font-semibold">{data.webhook.failures.length} webhook event{data.webhook.failures.length > 1 ? "s" : ""} failed and wait for Stripe&apos;s retry</p>
                <ul className="mt-1 space-y-1 text-caption">
                  {data.webhook.failures.map((f) => <li key={f.id}><span className="font-mono">{f.type}</span> · {f.attempts}× · {fmtDate(f.last_failed_at)} · {f.error}</li>)}
                </ul>
              </Notice>
            )}
          </Card>

          {!data.subscriptions.length ? <Empty icon={<CreditCard />} title="No subscriptions" /> : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-callout">
                <thead className="border-b border-line"><tr><Th>Member</Th><Th>Plan</Th><Th>Billing</Th><Th>Status</Th><Th>Period end</Th><Th>Started</Th><Th /></tr></thead>
                <tbody className="divide-y divide-line">
                  {data.subscriptions.map((s) => (
                    <tr key={s.id}>
                      <Td><span className="font-semibold">{s.nickname ?? "(deleted)"}</span><span className="block text-micro text-fg-3">{s.email}</span><span className="block text-micro text-fg-3">Member plan: {planName(s.member_plan)}{s.has_customer ? " · Stripe customer" : ""}</span></Td>
                      <Td>{planName(s.plan)}{s.club_name && <span className="block text-micro text-fg-3">{s.club_name}</span>}</Td>
                      <Td>{s.source === "admin_grant" ? "granted" : s.interval === "year" ? "Stripe, yearly" : s.interval === "month" ? "Stripe, monthly" : s.source}</Td>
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
                        <Td><Badge tone={p.status === "paid" ? "success" : p.status === "failed" ? "danger" : "neutral"}>{p.status}</Badge>{p.refunded_cents > 0 && p.status !== "refunded" && <span className="block text-micro text-fg-3">{formatEuro(p.refunded_cents)} refunded</span>}</Td>
                        <Td className="text-right font-semibold tabular-nums">{formatEuro(p.amount_cents)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
          </div>
          <div>
            <SectionTitle>Webhook log</SectionTitle>
            {!data.webhook.events.length ? <p className="text-callout text-fg-2">No Stripe events received yet.</p> : (
              <Card className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-callout">
                  <thead className="border-b border-line"><tr><Th>Received</Th><Th>Event</Th><Th>Object</Th><Th>Outcome</Th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.webhook.events.map((e) => (
                      <tr key={e.id}>
                        <Td>{fmtDate(e.processed_at)}</Td>
                        <Td className="font-mono text-caption">{e.type}{e.livemode === false && <span className="ml-1.5 text-fg-3">(test)</span>}</Td>
                        <Td className="font-mono text-caption text-fg-3">{e.object_id ?? "–"}</Td>
                        <Td><Badge tone={e.outcome === "processed" ? "success" : "neutral"}>{e.outcome}</Badge></Td>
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
