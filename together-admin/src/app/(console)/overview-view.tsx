"use client";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CircleDollarSign, Gavel, Repeat, UserPlus, Users, Wallet } from "lucide-react";
import { api, ago, compact, date, dayLabel, int, money, qs, until, useApi } from "@/lib/client";
import type { Overview } from "@/lib/types";
import { Badge, Card, Empty, ErrorState, HealthIcon, NA, PaymentStatus, rangeParams, RangePicker, SkeletonRows, SkeletonStats, SourceNote, Stat, UserStatus, useRange } from "@/components/ui";
import { BarChart, LineChart, SERIES, Sparkline } from "@/components/charts";
import { KV, Toolbar } from "@/components/page-tools";

const TONE_ICON: Record<string, string> = { good: "good", warning: "warning", critical: "critical", neutral: "" };

export function OverviewView() {
  const [range, setRange] = useRange();
  const path = `/api/overview${qs(rangeParams(range))}`;
  const { data, error, mutate, isLoading } = useApi<Overview>(path);

  const refresh = async () => {
    const fresh = await api<Overview>(`${path}${path.includes("?") ? "&" : "?"}refresh=1`);
    await mutate(fresh, { revalidate: false });
  };

  return (
    <>
      <Toolbar updatedAt={data?.generatedAt} onRefresh={refresh}>
        <RangePicker value={range} onChange={setRange} />
        {data && <span className="faint" style={{ fontSize: 12 }}>{data.range.label} · {data.range.tz}</span>}
        <Link href="/users" className="btn sm">Users</Link>
        <Link href="/analytics" className="btn sm">Analytics <ArrowRight size={14} /></Link>
      </Toolbar>
      {error && !data ? <ErrorState error={error} retry={() => mutate()} /> : !data || isLoading && !data ? <Loading /> : <Body d={data} />}
    </>
  );
}

function Loading() {
  return (
    <div className="stack" style={{ gap: 18 }}>
      <SkeletonStats />
      <div className="grid grid-main">
        <div className="card"><SkeletonRows rows={8} /></div>
        <div className="card"><SkeletonRows rows={8} /></div>
      </div>
    </div>
  );
}

function Body({ d }: { d: Overview }) {
  const f = d.finance;
  const cur = f.currency;
  const labels = d.series.growth.map((g) => dayLabel(g.key));
  const subs = d.subscriptions.counts;
  const paying = subs.active + subs.trialing;

  return (
    <div className="stack" style={{ gap: 18 }} data-testid="overview">
      <div className="overview-pulse" aria-label="Platform snapshot">
        <Link href="/users"><b>{int(d.users.active24h)}</b> active in 24 hours</Link>
        <Link href="/moderation"><b>{int(d.users.suspended)}</b> suspended</Link>
        <Link href="/moderation"><b>{int(d.users.banned)}</b> banned</Link>
        <Link href="/moderation"><b>{int(d.platform.reports_open)}</b> open reports <ArrowRight size={12} /></Link>
      </div>
      {(f.stripeError || d.subscriptions.stripeError) && (
        <div className="banner" role="status">
          <AlertTriangle size={16} />
          <span>
            Stripe could not be read ({f.stripeError ?? d.subscriptions.stripeError}). Payment figures below come from the app&apos;s own records, which only verified Stripe webhooks write. The Stripe balance is not shown.
          </span>
        </div>
      )}

      <div className="grid grid-4">
        <Stat
          testId="stat-users"
          label="Total users"
          icon={<Users />}
          value={int(d.users.total)}
          foot={<>{int(d.users.active7d)} active in the last 7 days</>}
          spark={<Sparkline values={d.series.growth.map((g) => g.total)} />}
        />
        <Stat
          testId="stat-new-users"
          label={`New users · ${d.range.label}`}
          icon={<UserPlus />}
          value={int(d.users.newInRange)}
          foot={<>{int(d.users.newToday)} today · {int(d.users.new7d)} in 7 days</>}
          spark={<Sparkline values={d.series.growth.map((g) => g.signups)} color={SERIES[2]} />}
        />
        <Stat
          testId="stat-revenue"
          label={`Gross revenue · ${d.range.label}`}
          icon={<CircleDollarSign />}
          value={money(f.totals.gross, cur)}
          foot={<>{int(f.totals.successfulCount)} successful payments · net {money(f.totals.net, cur)}</>}
          spark={<Sparkline values={d.series.revenue.map((r) => r.amount)} color={SERIES[1]} />}
        />
        <Stat
          testId="stat-subscriptions"
          label="Active subscriptions"
          icon={<Repeat />}
          value={int(paying)}
          foot={
            <>
              {subs.cancelingAtPeriodEnd ? `${int(subs.cancelingAtPeriodEnd)} cancel at period end · ` : ""}
              {int(subs.canceled)} cancelled{d.subscriptions.grants ? ` · ${int(d.subscriptions.grants)} admin grants` : ""}
            </>
          }
        />
      </div>

      <div className="grid grid-main">
        <Card title="Revenue" sub={`Gross successful payments per day, ${cur.toUpperCase()}`} actions={<SourceNote source={f.source} />}>
          <LineChart
            title="Revenue per day"
            labels={labels}
            series={[{ name: "Gross revenue", values: d.series.revenue.map((r) => r.amount), color: SERIES[0] }]}
            format={(n) => money(n, cur)}
            axisFormat={(n) => money(n, cur, { compact: true })}
            empty={<Empty title="No payments in this period" />}
          />
        </Card>
        <BalanceCard f={f} />
      </div>

      <div className="grid grid-2">
        <Card title="User growth" sub="New registrations per day">
          <BarChart title="New registrations per day" labels={labels} series={[{ name: "Registrations", values: d.series.growth.map((g) => g.signups), color: SERIES[2] }]} format={int} axisFormat={compact} empty={<Empty title="No registrations in this period" />} />
        </Card>
        <Card title="Subscriptions" sub="Started and cancelled per day">
          <BarChart
            title="Subscriptions started and cancelled per day"
            labels={labels}
            series={[
              { name: "Started", values: d.series.subscriptions.map((s) => s.started), color: SERIES[0] },
              { name: "Cancelled", values: d.series.subscriptions.map((s) => s.canceled), color: SERIES[1] },
            ]}
            format={int}
            axisFormat={compact}
            empty={<Empty title="No subscription changes in this period" />}
          />
        </Card>
      </div>

      <div className="grid grid-4">
        <Card title="Users">
          <KV
            rows={[
              ["Active · 24 h", int(d.users.active24h)],
              ["Active · 30 days", int(d.users.active30d)],
              ["New · 30 days", int(d.users.new30d)],
              ["Verified e-mail", int(d.users.verified)],
              ["Suspended", int(d.users.suspended)],
              ["Banned", <span key="b" className={d.users.banned ? "status-bad" : undefined}>{int(d.users.banned)}</span>],
            ]}
          />
        </Card>
        <Card title="Payments" sub={d.range.label}>
          <KV
            rows={[
              ["Revenue today", money(f.today, cur)],
              ["Revenue this month", money(f.month, cur)],
              ["Refunds", money(f.totals.refunds, cur)],
              ["Stripe fees", f.totals.fees === null ? <NA key="fees" why="Only available from the Stripe API" /> : money(f.totals.fees, cur)],
              ["Pending", <span key="p" title="Not yet succeeded; not counted as revenue">{int(f.totals.pendingCount)} · {money(f.totals.pendingAmount, cur)}</span>],
              ["Failed", `${int(f.totals.failedCount)} · ${money(f.totals.failedAmount, cur)}`],
            ]}
          />
        </Card>
        <Card title="Platform">
          <KV
            rows={[
              ["Communities", int(d.platform.communities)],
              ["Clubs", `${int(d.platform.clubs)} (${int(d.platform.clubs_verified)} verified)`],
              ["Active posts", int(d.platform.posts)],
              ["Active events", int(d.platform.events_active), "Scheduled events that have not ended"],
              ["Open reports", int(d.platform.reports_open)],
              ["Open appeals", int(d.platform.appeals_open)],
            ]}
          />
        </Card>
        <Card title="Status" actions={<Link className="btn ghost sm" href="/platform">Details <ArrowRight size={14} /></Link>}>
          <div className="health">
            <HealthIcon status={d.status.db.status} />
            <span className="name">Database</span>
            <span className="detail">{d.status.db.detail}</span>
          </div>
          <div className="health">
            <HealthIcon status={d.status.app.status} />
            <span className="name">TOGETHER app</span>
            <span className="detail">{d.status.app.detail}</span>
          </div>
          <div className="health">
            <HealthIcon status={f.stripeConfigured ? (f.stripeError ? "error" : "ok") : "not_configured"} />
            <span className="name">Stripe</span>
            <span className="detail">{f.stripeConfigured ? (f.stripeError ? "Unreachable" : `Connected${f.mode ? ` · ${f.mode} mode` : ""}`) : "No API key"}</span>
          </div>
        </Card>
      </div>

      <div className="grid grid-main">
        <Card title="Recent transactions" actions={<Link className="btn ghost sm" href="/payments">All payments <ArrowRight size={14} /></Link>} pad={false}>
          {d.lists.transactions.items.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Product</th>
                    <th>Status</th>
                    <th className="num">Amount</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {d.lists.transactions.items.map((t) => (
                    <tr key={t.id}>
                      <td>{t.userId ? <Link href={`/users/${t.userId}`}>{t.username ?? t.customerEmail ?? "User"}</Link> : (t.customerEmail ?? <span className="faint">Unknown</span>)}</td>
                      <td className="muted">{t.product}</td>
                      <td>
                        <PaymentStatus status={t.status} />
                      </td>
                      <td className="num">{money(t.amount, t.currency)}</td>
                      <td className="muted">{date(t.created, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No transactions in this period" />
          )}
        </Card>
        <Card title="Recent activity" pad={false}>
          {d.lists.activity.length ? (
            <ul className="feed" style={{ padding: "4px 20px 10px" }}>
              {d.lists.activity.map((a, i) => (
                <li key={i}>
                  <span className={`ico ${TONE_ICON[a.tone]}`} aria-hidden>
                    {a.kind === "moderation" ? <Gavel size={14} /> : a.kind === "payment" ? <Wallet size={14} /> : a.kind === "registration" ? <UserPlus size={14} /> : <AlertTriangle size={14} />}
                  </span>
                  <div className="body">
                    <b>{a.userId ? <Link href={`/users/${a.userId}`}>{a.title}</Link> : a.title}</b>
                    <p>{a.detail}</p>
                  </div>
                  <time dateTime={a.at} title={date(a.at, true)}>
                    {ago(a.at)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No activity yet" />
          )}
        </Card>
      </div>

      <div className="grid grid-2">
        <Card title="Recent registrations" pad={false} actions={<Link className="btn ghost sm" href="/users">All users <ArrowRight size={14} /></Link>}>
          {d.lists.registrations.length ? (
            <div className="table-wrap">
              <table className="table">
                <tbody>
                  {d.lists.registrations.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <Link href={`/users/${u.id}`}>{u.username ?? u.display_name ?? "No profile yet"}</Link>
                      </td>
                      <td className="muted">{u.country_code ?? "—"}</td>
                      <td>
                        <Badge>{u.plan}</Badge>
                      </td>
                      <td>
                        <UserStatus status={u.status} />
                      </td>
                      <td className="muted">{ago(u.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No registrations yet" />
          )}
        </Card>
        <Card title="Recent moderation" pad={false} actions={<Link className="btn ghost sm" href="/moderation">Moderation <ArrowRight size={14} /></Link>}>
          {d.lists.moderation.length ? (
            <div className="table-wrap">
              <table className="table">
                <tbody>
                  {d.lists.moderation.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <Link href={`/users/${m.user_id}`}>{m.username ?? "User"}</Link>
                      </td>
                      <td>
                        <Badge tone={m.kind === "ban" ? "critical" : m.kind === "suspension" ? "warning" : m.kind === "warning" ? "serious" : "neutral"}>{m.kind.replace(/_/g, " ")}</Badge>
                      </td>
                      <td className="muted" style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={m.reason}>
                        {m.reason}
                      </td>
                      <td className="muted">{m.expires_at ? until(m.expires_at) : ago(m.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No moderation actions yet" text="Warnings, suspensions and bans you issue appear here." />
          )}
        </Card>
      </div>
    </div>
  );
}

/** Stripe balance: what Stripe holds for you now, kept apart from revenue. Never estimated. */
export function BalanceCard({ f }: { f: Overview["finance"] }) {
  return (
    <Card className="feature" title="Stripe balance" sub="Funds held by Stripe right now: not the same as revenue" actions={f.mode ? <Badge tone={f.mode === "live" ? "good" : "warning"}>{f.mode} mode</Badge> : undefined}>
      {f.balance ? (
        <div className="stack" style={{ gap: 14 }} data-testid="stripe-balance">
          <div>
            <div className="stat-label">Available</div>
            {f.balance.available.length ? (
              f.balance.available.map((b) => (
                <div className="stat-value" key={`a-${b.currency}`}>
                  {money(b.amount, b.currency)}
                </div>
              ))
            ) : (
              <div className="stat-value">{money(0, f.currency)}</div>
            )}
            <div className="stat-foot">Can be paid out</div>
          </div>
          <div>
            <div className="stat-label">Pending</div>
            {f.balance.pending.length ? (
              f.balance.pending.map((b) => (
                <div className="stat-value small" key={`p-${b.currency}`}>
                  {money(b.amount, b.currency)}
                </div>
              ))
            ) : (
              <div className="stat-value small">{money(0, f.currency)}</div>
            )}
            <div className="stat-foot">Not yet available: still settling at Stripe</div>
          </div>
          {f.truncated && <p className="faint" style={{ fontSize: 12, margin: 0 }}>Totals use the most recent records only (Stripe page limit reached).</p>}
          <Link className="btn sm" href="/payments">
            Payouts & transactions <ArrowRight size={14} />
          </Link>
        </div>
      ) : (
        <Empty
          icon={<Wallet size={28} />}
          title={f.stripeConfigured ? "Stripe balance unavailable" : "Stripe is not connected"}
          text={f.stripeConfigured ? `Stripe could not be reached: ${f.stripeError ?? "unknown error"}. No balance is shown rather than a guess.` : "Add a Stripe secret key (ideally a restricted read-only key) to show the real balance. No balance is shown rather than a guess."}
        />
      )}
    </Card>
  );
}
