"use client";
import { Activity, FileText, MessageCircle, UserPlus } from "lucide-react";
import { compact, dayLabel, int, pct, qs, useApi } from "@/lib/client";
import type { Analytics } from "@/lib/types";
import { Card, Empty, ErrorState, rangeParams, RangePicker, SkeletonRows, SkeletonStats, Stat, useRange } from "@/components/ui";
import { BarChart, HBars, LineChart, SERIES, Sparkline } from "@/components/charts";
import { Toolbar } from "@/components/page-tools";

const RECENCY: Record<string, string> = { "24h": "Last 24 hours", "7d": "1–7 days ago", "30d": "7–30 days ago", older: "Over 30 days ago", never: "Never active" };

let regionNames: Intl.DisplayNames | null = null;
const country = (code: string | null) => {
  if (!code) return "Not set";
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
};

export function AnalyticsView() {
  const [range, setRange] = useRange();
  const { data, error, mutate } = useApi<Analytics>(`/api/analytics${qs(rangeParams(range))}`);

  return (
    <>
      <Toolbar updatedAt={data?.generatedAt} onRefresh={() => mutate()}>
        <RangePicker value={range} onChange={setRange} />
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
        <Body d={data} />
      )}
    </>
  );
}

function Body({ d }: { d: Analytics }) {
  const labels = d.series.growth.map((g) => dayLabel(g.key));
  const paidMembers = d.plans.filter(p => p.plan !== "free").reduce((n, p) => n + p.users, 0);
  const activeShare = d.users.total ? (d.users.active30d / d.users.total) * 100 : null;
  const recencyTotal = d.recency.reduce((a, r) => a + r.users, 0);

  return (
    <div className="stack" style={{ gap: 18 }} data-testid="analytics">
      <div className="grid grid-4">
        <Stat label={`Registrations · ${d.range.label}`} icon={<UserPlus />} value={int(d.totals.signups)} spark={<Sparkline values={d.series.growth.map((g) => g.signups)} color={SERIES[2]} />} />
        <Stat label="Monthly active users" icon={<Activity />} value={int(d.users.active30d)} foot={activeShare === null ? "No members yet" : `${pct(activeShare)} of ${int(d.users.total)} members`} />
        <Stat label="Posts · comments" icon={<FileText />} value={`${int(d.totals.posts)} · ${int(d.totals.comments)}`} foot={`${int(d.totals.events)} events created`} spark={<Sparkline values={d.series.content.map((c) => c.posts + c.comments)} />} />
        <Stat label="Messages" icon={<MessageCircle />} value={int(d.totals.messages)} foot="Sent by members (system messages excluded)" spark={<Sparkline values={d.series.messages.map((m) => m.value)} color={SERIES[1]} />} />
      </div>

      <div className="grid grid-2">
        <Card title="Community activity" sub={`${int(d.totals.communities)} created · ${int(d.totals.communityJoins)} retained active memberships joined in ${d.range.label.toLowerCase()}`}>
          <BarChart title="Communities created" labels={d.series.communities.map(c => dayLabel(c.key))} series={[{ name: "Communities", values: d.series.communities.map(c => c.value), color: SERIES[2] }, { name: "Retained joins", values: d.series.communityJoins.map(c => c.value), color: SERIES[1] }]} format={int} />
        </Card>
        <Card title="Paid plan adoption" sub="Current account-plan snapshot, including owner grants; this is not a historical purchase-conversion metric.">
          <div className="stat-value">{d.users.total ? pct(paidMembers / d.users.total * 100) : "—"}</div>
          <p className="muted">{int(paidMembers)} of {int(d.users.total)} current members have a paid plan.</p>
          <h3 style={{ marginTop: 24 }}>Signup → subscription</h3><div className="stat-value">{d.cohort.members ? pct(d.cohort.subscribed / d.cohort.members * 100) : "—"}</div><p className="muted">{int(d.cohort.subscribed)} of {int(d.cohort.members)} members who registered in the selected period currently have an active Stripe subscription, according to stored subscription records. Grants and trials excluded; current status, not a historical snapshot.</p>
        </Card>
      </div>
      <div className="grid grid-2">
        <Card title="Members over time" sub="Total registered members (deleted accounts excluded)">
          <LineChart title="Total members" labels={labels} series={[{ name: "Members", values: d.series.growth.map((g) => g.total) }]} format={int} axisFormat={compact} />
        </Card>
        <Card title="Content created" sub="Per day">
          <BarChart
            title="Posts, comments and events per day"
            labels={labels}
            series={[
              { name: "Posts", values: d.series.content.map((c) => c.posts) },
              { name: "Comments", values: d.series.content.map((c) => c.comments) },
              { name: "Events", values: d.series.content.map((c) => c.events) },
            ]}
            format={int}
            axisFormat={compact}
            empty={<Empty title="No content in this period" />}
          />
        </Card>
      </div>

      <div className="grid grid-2">
        <Card title="Messages" sub="Per day">
          <LineChart title="Messages per day" labels={labels} series={[{ name: "Messages", values: d.series.messages.map((m) => m.value), color: SERIES[1] }]} format={int} axisFormat={compact} empty={<Empty title="No messages in this period" />} />
        </Card>
        <Card title="Safety" sub="Reports filed and owner moderation actions per day">
          <BarChart
            title="Reports and moderation actions per day"
            labels={labels}
            series={[
              { name: "Reports", values: d.series.safety.map((s) => s.reports), color: SERIES[1] },
              { name: "Owner actions", values: d.series.safety.map((s) => s.moderation), color: SERIES[0] },
            ]}
            format={int}
            axisFormat={compact}
            empty={<Empty title="No reports or actions in this period" />}
          />
        </Card>
      </div>

      <div className="grid grid-3">
        <Card title="Last active" sub={`${int(recencyTotal)} members`}>
          <HBars rows={d.recency.map((r) => ({ label: RECENCY[r.bucket] ?? r.bucket, value: r.users }))} format={int} />
        </Card>
        <Card title="Top countries" sub="From member profiles">
          <HBars rows={d.countries.map((c) => ({ label: country(c.country), value: c.users }))} format={int} empty="No countries set yet." />
        </Card>
        <Card title="Plans & report reasons">
          <HBars rows={d.plans.map((p) => ({ label: p.plan, value: p.users }))} format={int} />
          <div className="nav-label" style={{ margin: "16px 0 6px", padding: 0 }}>
            Report reasons · {d.range.label}
          </div>
          <HBars rows={d.reportReasons.map((r) => ({ label: r.reason.replace(/_/g, " "), value: r.reports }))} format={int} empty="No reports in this period." />
        </Card>
      </div>
    </div>
  );
}
