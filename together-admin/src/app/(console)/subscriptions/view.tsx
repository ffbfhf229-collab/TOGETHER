"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, CalendarX, CircleCheck, Gift, Search, XCircle } from "lucide-react";
import { api, date, int, money, useApi } from "@/lib/client";
import type { Subscriptions } from "@/lib/types";
import { Badge, Card, Empty, ErrorState, SkeletonRows, SkeletonStats, SourceNote, Stat, SubStatus } from "@/components/ui";
import { HBars } from "@/components/charts";
import { Toolbar } from "@/components/page-tools";

const FILTERS: [string, string, (s: Subscriptions["subscriptions"][number]) => boolean][] = [
  ["all", "All", () => true],
  ["active", "Active", (s) => s.status === "active" || s.status === "trialing"],
  ["failed", "Failed renewals", (s) => s.status === "past_due" || s.status === "unpaid" || s.status === "incomplete"],
  ["ending", "Cancel at period end", (s) => s.status === "active" && s.cancelAtPeriodEnd],
  ["canceled", "Cancelled", (s) => s.status === "canceled" || s.status === "incomplete_expired"],
];

export function SubscriptionsView() {
  const { data, error, mutate } = useApi<Subscriptions>("/api/subscriptions");
  const [filter, setFilter] = useState("all");
  const [plan, setPlan] = useState("all");
  const [q, setQ] = useState("");

  const rows = useMemo(() => {
    if (!data) return [];
    const pred = FILTERS.find(([k]) => k === filter)?.[2] ?? (() => true);
    const s = q.trim().toLowerCase();
    return data.subscriptions.filter((x) => pred(x) && (plan === "all" || x.plan === plan) && (!s || [x.id, x.username, x.customerEmail, x.userId].some((v) => v?.toLowerCase().includes(s))));
  }, [data, filter, plan, q]);

  const plans = useMemo(() => [...new Set(data?.subscriptions.map((s) => s.plan) ?? [])].sort(), [data]);

  return (
    <>
      <Toolbar updatedAt={data?.fetchedAt} onRefresh={async () => mutate(await api<Subscriptions>("/api/subscriptions?refresh=1"), { revalidate: false })}>
        {data && <SourceNote source={data.source} error={data.stripeError} />}
      </Toolbar>
      {error && !data ? (
        <ErrorState error={error} retry={() => mutate()} />
      ) : !data ? (
        <div className="stack" style={{ gap: 18 }}>
          <SkeletonStats />
          <div className="card">
            <SkeletonRows rows={10} />
          </div>
        </div>
      ) : (
        <div className="stack" style={{ gap: 18 }} data-testid="subscriptions">
          {data.stripeError && (
            <div className="banner" role="status">
              <AlertTriangle size={16} />
              <span>Stripe could not be read ({data.stripeError}). The list comes from the app&apos;s webhook records.</span>
            </div>
          )}
          <div className="grid grid-4">
            <Stat testId="subs-active" label="Active" icon={<CircleCheck />} value={int(data.counts.active + data.counts.trialing)} foot={data.counts.trialing ? `${int(data.counts.trialing)} in trial` : "Paying now"} />
            <Stat testId="subs-failed" label="Failed renewals" icon={<XCircle />} value={int(data.counts.pastDue + data.counts.unpaid + data.counts.incomplete)} foot={`${int(data.counts.pastDue)} past due · ${int(data.counts.unpaid)} unpaid · ${int(data.counts.incomplete)} incomplete`} />
            <Stat testId="subs-ending" label="Cancel at period end" icon={<CalendarX />} value={int(data.counts.cancelingAtPeriodEnd)} foot="Still active until the period ends" />
            <Stat testId="subs-canceled" label="Cancelled" icon={<XCircle />} value={int(data.counts.canceled)} foot={data.truncated ? "Most recent only (Stripe page limit)" : "All time"} />
          </div>

          <div className="grid grid-main">
            <Card title="All subscriptions" pad={false}>
              <div className="filters" style={{ padding: "0 20px 14px" }}>
                <div className="seg" role="group" aria-label="Status">
                  {FILTERS.map(([k, l]) => (
                    <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                      {l}
                    </button>
                  ))}
                </div>
                <select className="select" aria-label="Plan" value={plan} onChange={(e) => setPlan(e.target.value)}>
                  <option value="all">All plans</option>
                  {plans.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <label className="search">
                  <Search size={15} aria-hidden />
                  <input className="input" type="search" placeholder="Member, e-mail or subscription ID" aria-label="Search subscriptions" value={q} onChange={(e) => setQ(e.target.value)} />
                </label>
              </div>
              {rows.length ? (
                <div className="table-wrap">
                  <table className="table" data-testid="subscriptions-table">
                    <thead>
                      <tr>
                        <th>Member</th>
                        <th>Plan</th>
                        <th>Status</th>
                        <th className="num">Price</th>
                        <th>Next billing / ends</th>
                        <th>Started</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((s) => (
                        <tr key={s.id} title={s.id}>
                          <td>{s.userId ? <Link href={`/users/${s.userId}`}>{s.username ?? s.customerEmail ?? "Member"}</Link> : (s.customerEmail ?? <span className="faint">Unknown</span>)}</td>
                          <td>
                            <Badge tone="info">{s.plan}</Badge>
                          </td>
                          <td>
                            <SubStatus status={s.status} canceling={s.status === "active" && s.cancelAtPeriodEnd} />
                          </td>
                          <td className="num">{s.amount !== null && s.currency ? `${money(s.amount, s.currency)}${s.interval ? ` / ${s.interval}` : ""}` : <span className="faint">—</span>}</td>
                          <td className="muted">{s.status === "canceled" ? (s.canceledAt ? `Ended ${date(s.canceledAt)}` : "Ended") : s.currentPeriodEnd ? date(s.currentPeriodEnd) : "—"}</td>
                          <td className="muted">{date(s.created)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty title="No subscriptions" text={data.subscriptions.length ? "Nothing matches these filters." : "Paid subscriptions appear here once members subscribe."} />
              )}
            </Card>
            <div className="stack" style={{ gap: 18 }}>
              <Card title="Active by plan">
                <HBars rows={Object.entries(data.byPlan).map(([label, value]) => ({ label, value }))} format={int} empty="No active paid subscriptions." />
              </Card>
              <Card title="Granted by an admin" sub="Free access granted in the app, not paid through Stripe" pad={false}>
                {data.grants.length ? (
                  <ul className="feed" style={{ padding: "4px 20px 10px" }}>
                    {data.grants.slice(0, 12).map((g) => (
                      <li key={g.id}>
                        <span className="ico" aria-hidden>
                          <Gift size={14} />
                        </span>
                        <div className="body">
                          <b>{g.userId ? <Link href={`/users/${g.userId}`}>{g.username ?? g.customerEmail ?? "Member"}</Link> : "Member"}</b>
                          <p>
                            {g.plan} · {g.status}
                            {g.currentPeriodEnd ? ` · until ${date(g.currentPeriodEnd)}` : ""}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No granted subscriptions" />
                )}
              </Card>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
