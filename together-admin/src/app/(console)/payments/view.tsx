"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDownToLine, CircleDollarSign, Clock, Download, Landmark, RotateCcw, Search, Wallet } from "lucide-react";
import { api, date, dayLabel, int, money, qs, useApi } from "@/lib/client";
import type { Payments } from "@/lib/types";
import { Badge, Card, Empty, ErrorState, NA, PaymentStatus, rangeParams, RangePicker, SkeletonRows, SkeletonStats, SourceNote, Stat, useRange, type Tone } from "@/components/ui";
import { BarChart, LineChart, SERIES } from "@/components/charts";
import { Toolbar } from "@/components/page-tools";
import { BalanceCard } from "../overview-view";

const PAYOUT_TONE: Record<string, Tone> = { paid: "good", pending: "warning", in_transit: "info", canceled: "neutral", failed: "critical" };

function csv(rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    // Neutralise spreadsheet formulas and quote everything.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

export function PaymentsView() {
  const [range, setRange] = useRange();
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const path = `/api/payments${qs({ ...rangeParams(range), status })}`;
  const { data, error, mutate } = useApi<Payments>(path);

  const refresh = async () => mutate(await api<Payments>(`${path}&refresh=1`), { revalidate: false });

  const items = useMemo(() => {
    const all = data?.transactions.items ?? [];
    const s = q.trim().toLowerCase();
    if (!s) return all;
    return all.filter((t) => [t.id, t.customer, t.customerEmail, t.userId, t.username, t.product].some((v) => v?.toLowerCase().includes(s)));
  }, [data, q]);

  const download = () => {
    const body = csv([
      ["transaction_id", "created", "status", "amount", "refunded", "currency", "customer", "customer_email", "user_id", "username", "product", "source"],
      ...items.map((t) => [t.id, t.created, t.status, t.amount / 100, t.refunded / 100, t.currency, t.customer, t.customerEmail, t.userId, t.username, t.product, t.source]),
    ]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
    a.download = `together-payments-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <Toolbar updatedAt={data?.summary.fetchedAt} onRefresh={refresh}>
        <RangePicker value={range} onChange={setRange} />
      </Toolbar>
      <CalendarPeriods onPick={setRange} />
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
        <Body d={data} items={items} status={status} setStatus={setStatus} q={q} setQ={setQ} download={download} />
      )}
    </>
  );
}

function Body({ d, items, status, setStatus, q, setQ, download }: { d: Payments; items: Payments["transactions"]["items"]; status: string; setStatus: (s: string) => void; q: string; setQ: (s: string) => void; download: () => void }) {
  const f = d.summary;
  const cur = f.currency;
  const months = d.finance.months;
  const other = Object.entries(f.otherCurrencies);

  return (
    <div className="stack" style={{ gap: 18 }} data-testid="payments">
      {f.stripeError && (
        <div className="banner" role="status">
          <AlertTriangle size={16} />
          <span>Stripe could not be read ({f.stripeError}). Figures come from the app&apos;s webhook records. The balance and payouts are not shown.</span>
        </div>
      )}
      {!f.stripeConfigured && (
        <div className="banner info" role="status">
          <AlertTriangle size={16} />
          <span>Stripe is not connected. Totals come from payments the app recorded from verified Stripe webhooks. Add a restricted read-only Stripe key to see the balance, fees and payouts.</span>
        </div>
      )}

      <div className="grid grid-4">
        <Stat testId="pay-gross" label={`Gross revenue · ${d.range.label}`} icon={<CircleDollarSign />} value={money(f.totals.gross, cur)} foot={`${int(f.totals.successfulCount)} successful payments`} />
        <Stat testId="pay-refunds" label="Refunds" icon={<RotateCcw />} value={money(f.totals.refunds, cur)} foot={f.totals.disputes ? `Disputes ${money(f.totals.disputes, cur)}` : "Money returned to customers"} />
        <Stat
          testId="pay-net"
          label="Net"
          icon={<Wallet />}
          value={money(f.totals.net, cur)}
          foot={f.totals.fees === null ? <>After refunds · Stripe fees <NA why="Only available from the Stripe API" /></> : `After refunds and ${money(f.totals.fees, cur)} Stripe fees`}
        />
        <Stat testId="pay-pending" label="Pending · Failed" icon={<Clock />} value={`${int(f.totals.pendingCount)} · ${int(f.totals.failedCount)}`} foot={`${money(f.totals.pendingAmount, cur)} pending is not counted as revenue`} />
      </div>
      {other.length > 0 && (
        <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
          Also received in other currencies (not included above):{" "}
          {other.map(([c, v]) => `${money(v.gross, c)} gross / ${money(v.net, c)} net`).join(" · ")}
        </p>
      )}

      <div className="grid grid-main">
        <Card title="Revenue per day" sub={`Gross successful payments, ${cur.toUpperCase()} · ${d.range.label}`} actions={<SourceNote source={f.source} />}>
          <LineChart
            title="Revenue per day"
            labels={f.series.map((s) => dayLabel(s.key))}
            series={[{ name: "Gross revenue", values: f.series.map((s) => s.amount) }]}
            format={(n) => money(n, cur)}
            axisFormat={(n) => money(n, cur, { compact: true })}
            empty={<Empty title="No payments in this period" />}
          />
        </Card>
        <BalanceCard f={f} />
      </div>

      <div className="grid grid-main">
        <Card title="Revenue by month" sub="Last 12 months from Stripe balance transactions: gross and net after refunds and fees">
          {months.length ? (
            <BarChart
              title="Revenue by month"
              labels={months.map((m) => dayLabel(m.key))}
              series={[
                { name: "Gross", values: months.map((m) => m.gross), color: SERIES[0] },
                { name: "Net", values: months.map((m) => m.net), color: SERIES[2] },
              ]}
              format={(n) => money(n, d.finance.currency)}
              axisFormat={(n) => money(n, d.finance.currency, { compact: true })}
            />
          ) : (
            <Empty title="Monthly revenue needs the Stripe API" text={d.finance.stripeError ? `Stripe: ${d.finance.stripeError}` : "Connect Stripe to see revenue by month."} />
          )}
        </Card>
        <Card title="Payouts" sub="Transfers from Stripe to your bank, made by Stripe on its schedule" pad={false}>
          {d.finance.payouts.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th className="num">Amount</th>
                    <th>Status</th>
                    <th>Arrival</th>
                  </tr>
                </thead>
                <tbody>
                  {d.finance.payouts.map((p) => (
                    <tr key={p.id} title={p.id}>
                      <td className="num">{money(p.amount, p.currency)}</td>
                      <td>
                        <Badge tone={PAYOUT_TONE[p.status] ?? "neutral"}>{p.status.replace(/_/g, " ")}</Badge>
                      </td>
                      <td className="muted">{date(p.arrivalDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<Landmark size={28} />} title={d.finance.stripeConfigured ? "No payouts yet" : "Payouts need the Stripe API"} text="This console only shows payouts. It cannot move money." />
          )}
        </Card>
      </div>

      <Card
        title="Transactions"
        sub={`${d.range.label}${d.transactions.truncated ? " · most recent only (Stripe page limit)" : ""}`}
        pad={false}
        actions={
          <button className="btn sm" onClick={download} disabled={!items.length}>
            <Download size={14} /> CSV
          </button>
        }
      >
        <div className="filters" style={{ padding: "0 20px 14px" }}>
          <div className="seg" role="group" aria-label="Status">
            {(
              [
                ["all", "All"],
                ["succeeded", "Succeeded"],
                ["pending", "Pending"],
                ["failed", "Failed"],
                ["refunded", "Refunded"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} aria-pressed={status === k} onClick={() => setStatus(k)}>
                {l}
              </button>
            ))}
          </div>
          <label className="search">
            <Search size={15} aria-hidden />
            <input className="input" type="search" placeholder="Customer, e-mail, user ID or transaction ID" aria-label="Search transactions" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <SourceNote source={d.transactions.source} />
        </div>
        {items.length ? (
          <div className="table-wrap">
            <table className="table" data-testid="transactions-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>User ID</th>
                  <th>Product</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th>Transaction ID</th>
                </tr>
              </thead>
              <tbody>
                {items.map((t) => (
                  <tr key={t.id}>
                    <td>
                      {t.userId ? <Link href={`/users/${t.userId}`}>{t.username ?? t.customerEmail ?? "Member"}</Link> : <span>{t.customerEmail ?? <span className="faint">Unknown</span>}</span>}
                      {t.customer && <div className="faint mono" style={{ fontSize: 11 }}>{t.customer}</div>}
                    </td>
                    <td className="mono faint" title={t.userId ?? undefined}>
                      {t.userId ? t.userId.slice(0, 8) : "—"}
                    </td>
                    <td className="muted">{t.product}</td>
                    <td className="num">
                      {money(t.amount, t.currency)}
                      {t.refunded > 0 && (
                        <div className="faint" style={{ fontSize: 11.5 }}>
                          <ArrowDownToLine size={11} style={{ verticalAlign: -1 }} /> {money(t.refunded, t.currency)} refunded
                        </div>
                      )}
                    </td>
                    <td title={t.failureMessage ?? undefined}>
                      <PaymentStatus status={t.status} />
                    </td>
                    <td className="muted">{date(t.created, true)}</td>
                    <td className="mono faint" style={{ fontSize: 11.5 }}>
                      {t.id}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No transactions" text={q ? "Nothing matches the search." : `No ${status === "all" ? "" : status + " "}payments in this period.`} />
        )}
      </Card>
      <p className="faint" style={{ fontSize: 12, margin: 0 }}>
        Amounts are shown in each payment&apos;s own currency. Gross revenue counts only succeeded payments. Pending payments are shown separately and never counted as revenue. Stripe&apos;s available balance is what Stripe can pay out now; it is not the same as revenue.
      </p>
    </div>
  );
}

function CalendarPeriods({ onPick }: { onPick: (v: import("@/components/ui").RangeValue) => void }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const pad = (n: number) => String(n).padStart(2, "0");
  const apply = (fullYear: boolean) => {
    const from = fullYear ? year + "-01-01" : year + "-" + pad(month + 1) + "-01";
    const lastDay = new Date(year, month + 1, 0).getDate();
    const end = fullYear ? year + "-12-31" : year + "-" + pad(month + 1) + "-" + pad(lastDay);
    const today = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
    onPick({ range: "custom", from, to: end > today ? today : end });
  };
  return <div className="row wrap" style={{ marginBottom: 22 }} aria-label="Calendar periods"><span className="faint">Calendar view</span><select className="select" aria-label="Financial year" value={year} onChange={e => { const y = Number(e.target.value); setYear(y); if (y === now.getFullYear()) setMonth(m => Math.min(m, now.getMonth())); }}>{Array.from({ length: 5 }, (_, i) => now.getFullYear() - i).map(y => <option key={y}>{y}</option>)}</select><select className="select" aria-label="Financial month" value={month} onChange={e => setMonth(Number(e.target.value))}>{Array.from({ length: year === now.getFullYear() ? now.getMonth() + 1 : 12 }, (_, i) => <option key={i} value={i}>{new Date(2024, i).toLocaleString("en", { month: "long" })}</option>)}</select><button className="btn sm" onClick={() => apply(false)}>View month</button><button className="btn sm" onClick={() => apply(true)}>View year</button></div>;
}
