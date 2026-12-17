"use client";

import useSWR from "swr";
import { AdminPage, DailyBars, StatTile } from "@/components/admin";
import { ErrorState, SectionTitle, Skeleton } from "@/components/ui/core";
import { formatEuro } from "@/lib/constants";

type Stats = {
  users: { total: number; new_7d: number; active_1d: number; active_30d: number; minors: number; suspended: number; banned: number; premium: number; legacy: number };
  posts: { total: number; new_7d: number; removed: number; promoted: number };
  reports: { open: number; reviewing: number; urgent: number };
  clubs: { verified: number; queue: number; active: number };
  communities: number;
  support: number;
  events: { upcoming: number; venue_queue: number };
  money: { revenue_30d: number; failed_30d: number } | null;
  subscriptions: { club: number; premium: number; past_due: number };
  series: { signups: { day: string; n: number }[]; posts: { day: string; n: number }[] };
};

export default function AdminOverview() {
  const { data, error, isLoading, mutate } = useSWR<Stats>("/api/admin/stats", { refreshInterval: 60_000 });
  return (
    <AdminPage title="Admin" subtitle="Platform overview">
      {isLoading ? <Skeleton className="h-96 rounded-card" /> : error || !data ? <ErrorState error={error} retry={() => mutate()} /> : (
        <div className="space-y-8">
          <section>
            <SectionTitle>Needs attention</SectionTitle>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <StatTile label="Open reports" value={data.reports.open + data.reports.reviewing} hint={data.reports.urgent ? `${data.reports.urgent} urgent` : "None urgent"} href="/admin/reports" tone={data.reports.urgent ? "danger" : undefined} />
              <StatTile label="Problem reports" value={data.support} href="/admin/support" tone={data.support ? "warning" : undefined} />
              <StatTile label="Clubs to verify" value={data.clubs.queue} href="/admin/clubs" tone={data.clubs.queue ? "warning" : undefined} />
              <StatTile label="Venues to approve" value={data.events.venue_queue} href="/admin/events" tone={data.events.venue_queue ? "warning" : undefined} />
              <StatTile label="Payments past due" value={data.subscriptions.past_due} hint={data.money ? `${data.money.failed_30d} failed payments (30 days)` : undefined} />
            </div>
          </section>
          <section className="grid gap-4 lg:grid-cols-2">
            <DailyBars title="New members per day" data={data.series.signups} />
            <DailyBars title="New posts per day" data={data.series.posts} />
          </section>
          <section>
            <SectionTitle>Members</SectionTitle>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatTile label="Members" value={data.users.total.toLocaleString("en-GB")} hint={`+${data.users.new_7d} this week`} href="/admin/users" />
              <StatTile label="Active today" value={data.users.active_1d} hint={`${data.users.active_30d} in 30 days`} />
              <StatTile label="Teens (13–17)" value={data.users.minors} />
              <StatTile label="Suspended / banned" value={`${data.users.suspended} / ${data.users.banned}`} />
            </div>
          </section>
          <section>
            <SectionTitle>Content & groups</SectionTitle>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatTile label="Posts" value={data.posts.total.toLocaleString("en-GB")} hint={`+${data.posts.new_7d} this week · ${data.posts.removed} removed`} href="/admin/posts" />
              <StatTile label="Verified clubs" value={data.clubs.verified} hint={`${data.clubs.active} with active plan`} />
              <StatTile label="Communities" value={data.communities} href="/admin/communities" />
              <StatTile label="Upcoming events" value={data.events.upcoming} />
            </div>
          </section>
          <section>
            <SectionTitle>Revenue</SectionTitle>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {data.money && <StatTile label="Revenue, net of refunds (30 days)" value={formatEuro(data.money.revenue_30d)} href="/admin/subscriptions" />}
              <StatTile label="TOGETHER PREMIUM" value={data.users.premium} hint={data.users.legacy ? `+ ${data.users.legacy} on earlier Plus/Master` : undefined} />
              <StatTile label="TOGETHER CLUB" value={data.subscriptions.club} />
            </div>
            <p className="mt-2 text-micro text-fg-3">Promoted posts running now: {data.posts.promoted}</p>
          </section>
        </div>
      )}
    </AdminPage>
  );
}
