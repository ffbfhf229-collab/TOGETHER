"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BadgeCheck, CalendarDays, CalendarPlus, Eye, Hash, Heart, LayoutDashboard, MessageCircle, Minus, PenLine, ShieldCheck,
  Sparkles, UserPlus, Users,
} from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { useUser } from "@/components/providers";
import { Badge, ButtonLink, Card, Empty, ErrorState, Skeleton } from "@/components/ui/core";
import { cn } from "@/lib/cn";
import { formatEuro } from "@/lib/constants";
import { compact, dateTime, timeAgo } from "@/lib/format";
import type { Dashboard, DashboardActivity, DashboardGroup, WeekPoint } from "@/server/dashboard";

/**
 * Creator dashboard. Every figure comes from /api/dashboard, which counts
 * stored rows (src/server/dashboard.ts); nothing here is estimated or padded.
 * Charts: one series each, in the member's accent colour, bars capped at 24px,
 * hairline grid, the latest value labelled, hover / keyboard readout and a
 * table view for every chart.
 */
export function DashboardView() {
  const { data, error, isLoading, mutate } = useSWR<Dashboard>("/api/dashboard");
  return (
    <>
      <PageHeader width="lg" title="Dashboard" subtitle="Your groups, events and posts" bell actions={<ButtonLink href="/create" size="sm" variant="secondary"><PenLine /> Create a post</ButtonLink>} />
      <PageBody width="lg">
        {error ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : isLoading || !data ? (
          <Loading />
        ) : (
          <Body d={data} />
        )}
      </PageBody>
    </>
  );
}

function Loading() {
  return (
    <div role="status" aria-label="Loading your dashboard" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[104px] rounded-[20px]" />)}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-64 rounded-[24px]" />
        <Skeleton className="h-64 rounded-[24px]" />
      </div>
      <Skeleton className="h-48 rounded-[24px]" />
    </div>
  );
}

function Body({ d }: { d: Dashboard }) {
  const t = d.totals;
  const runsGroups = d.groups.length > 0;
  return (
    <div className="dashboard-workspace min-w-0 space-y-6">
      <p className="text-caption text-fg-3">Last 30 days, compared with the 30 days before. Counted from real activity on TOGETHER; your own likes, views and sign-ups aren&apos;t included.</p>

      <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat i={0} icon={<UserPlus />} label="New members" value={t.newMembers30} prev={t.newMembersPrev30} note={runsGroups ? `${compact(t.members)} in total` : "Run a group to see this"} />
        <Stat i={1} icon={<Heart />} label="Likes, comments and saves" value={t.interactions30} prev={t.interactionsPrev30} note="on your posts" />
        <Stat i={2} icon={<Eye />} label="Post views" value={t.views30} prev={t.viewsPrev30} note="people who saw your posts" />
        <Stat i={3} icon={<CalendarDays />} label="Event sign-ups" value={t.registrations30} prev={t.registrationsPrev30} note="for your events" />
      </section>

      {t.pending > 0 && (
        <Card className="reveal flex flex-wrap items-center gap-3 border-accent/30 bg-accent-soft p-4">
          <span className="flex size-10 items-center justify-center text-accent"><Users className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t.pending === 1 ? "1 join request is waiting" : `${t.pending} join requests are waiting`}</p>
            <p className="text-caption text-fg-2">{d.groups.filter((g) => g.pending > 0).map((g) => `${g.name} (${g.pending})`).join(" · ")}</p>
          </div>
          {(() => {
            const first = d.groups.find((g) => g.pending > 0)!;
            return <ButtonLink href={first.manageHref} size="sm">Review requests</ButtonLink>;
          })()}
        </Card>
      )}

      <section aria-label="Growth" className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        <ChartCard
          title="New members per week"
          caption={runsGroups ? "Everyone who joined your clubs and communities, last 12 weeks" : "Members who join clubs and communities you run"}
          points={d.memberWeeks}
          noun={["new member", "new members"]}
          empty={runsGroups ? "No one joined in the last 12 weeks." : "You don't run a club or community yet."}
        />
        <ChartCard
          title="Likes, comments and saves per week"
          caption="On your posts, last 12 weeks"
          points={d.interactionWeeks}
          noun={["interaction", "interactions"]}
          empty="No likes, comments or saves in the last 12 weeks."
        />
      </section>

      <Groups groups={d.groups} />

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[1.15fr_1fr]">
        <Events events={d.events} runsGroups={runsGroups} />
        <Activity items={d.activity} />
      </div>

      <TopPosts posts={d.topPosts} />

      <PlanCard plan={d.plan} clubs={d.groups.filter((g) => g.kind === "club")} />
    </div>
  );
}

/* ─── stat tiles ───────────────────────────────────────────────────────── */

function Stat({ i, icon, label, value, prev, note }: { i: number; icon: ReactNode; label: string; value: number; prev: number; note: string }) {
  const diff = value - prev;
  const dir = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  return (
    <Card className="dashboard-metric reveal" style={{ ["--i" as string]: i }}>
      <p className="flex items-center gap-2 text-caption font-medium text-fg-2 [&_svg]:size-4 [&_svg]:text-fg-3">{icon}{label}</p>
      <p className="mt-2 text-[28px] leading-none font-semibold tracking-[-0.02em]">{compact(value)}</p>
      <p className={cn("mt-2 flex items-start gap-1 text-micro font-medium", dir === "up" ? "text-success" : dir === "down" ? "text-danger" : "text-fg-3")}>
        {dir === "up" ? <ArrowUpRight className="mt-px size-3.5 shrink-0" aria-hidden /> : dir === "down" ? <ArrowDownRight className="mt-px size-3.5 shrink-0" aria-hidden /> : <Minus className="mt-px size-3.5 shrink-0" aria-hidden />}
        <span>{dir === "flat" ? "Same as" : `${diff > 0 ? "+" : "−"}${compact(Math.abs(diff))} vs`} previous 30 days</span>
      </p>
      <p className="mt-0.5 truncate text-micro text-fg-3">{note}</p>
    </Card>
  );
}

/* ─── column chart ─────────────────────────────────────────────────────── */

const H = 210;
const PAD = { top: 22, right: 8, bottom: 26, left: 34 };

/** The chart is drawn at its real width (no scaling), so text stays 11–12px on every screen. */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceMax(v: number) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
const weekLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function ChartCard({ title, caption, points, noun, empty }: { title: string; caption: string; points: WeekPoint[]; noun: [string, string]; empty: string }) {
  const [active, setActive] = useState<number | null>(null);
  const id = useId();
  const [box, W] = useWidth(480);
  const total = points.reduce((n, p) => n + p.value, 0);
  const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, points.length);
  const barW = Math.min(24, band * 0.62);
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const last = points.length - 1;
  const say = (v: number) => `${v.toLocaleString("en")} ${v === 1 ? noun[0] : noun[1]}`;

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W - PAD.left;
    const i = Math.floor(x / band);
    setActive(i >= 0 && i < points.length ? i : null);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    setActive((a) => {
      const cur = a ?? last;
      if (e.key === "Home") return 0;
      if (e.key === "End") return last;
      return Math.max(0, Math.min(last, cur + (e.key === "ArrowRight" ? 1 : -1)));
    });
  };
  const shown = active ?? null;

  return (
    <Card className="reveal min-w-0">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-0.5 text-caption text-fg-3">{caption}</p>
      <p className="mt-3 text-caption text-fg-2"><strong className="text-body font-semibold text-fg">{total.toLocaleString("en")}</strong> in 12 weeks</p>
      <div
        ref={box}
        className="relative mt-2 w-full min-w-0 overflow-hidden rounded-[12px] outline-none focus-visible:ring-2 focus-visible:ring-accent"
        tabIndex={0}
        role="group"
        aria-label={`${title}. ${total === 0 ? empty : `${say(total)} in 12 weeks, ${say(points[last]?.value ?? 0)} this week.`} Use the arrow keys to read each week.`}
        aria-describedby={`${id}-readout`}
        onKeyDown={onKey}
        onFocus={() => setActive((a) => a ?? last)}
        onBlur={() => setActive(null)}
      >
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block touch-pan-y" aria-hidden onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setActive(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--line-strong, var(--line))" strokeWidth={1} shapeRendering="crispEdges" />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--fg-3)] text-[11px] tabular-nums">{t.toLocaleString("en")}</text>
            </g>
          ))}
          {points.map((p, i) => {
            const cx = PAD.left + band * i + band / 2;
            const top = y(p.value);
            const h = PAD.top + plotH - top;
            const r = Math.min(4, h, barW / 2);
            const x0 = cx - barW / 2;
            const base = PAD.top + plotH;
            const dimmed = shown !== null && shown !== i;
            return (
              <g key={p.week}>
                {h > 0 && (
                  <path
                    d={`M${x0},${base} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + barW - r} Q${x0 + barW},${top} ${x0 + barW},${top + r} V${base} Z`}
                    fill="var(--accent)"
                    opacity={dimmed ? 0.45 : 1}
                    className="transition-opacity duration-150"
                  />
                )}
                {i % (band < 34 ? 4 : 3) === last % (band < 34 ? 4 : 3) && (
                  <text x={cx} y={H - 8} textAnchor="middle" className="fill-[var(--fg-3)] text-[11px]">{weekLabel(p.week)}</text>
                )}
                {i === last && p.value > 0 && shown === null && (
                  <text x={cx} y={top - 6} textAnchor="middle" className="fill-[var(--fg)] text-[12px] font-semibold tabular-nums">{p.value.toLocaleString("en")}</text>
                )}
                {shown === i && <line x1={cx} x2={cx} y1={PAD.top} y2={base} stroke="var(--fg-3)" strokeWidth={1} opacity={0.35} />}
              </g>
            );
          })}
        </svg>
        {total === 0 && (
          <p className="pointer-events-none absolute inset-x-0 top-[38%] text-center text-callout text-fg-3">{empty}</p>
        )}
        <div
          id={`${id}-readout`}
          aria-live="polite"
          className={cn(
            "glass-panel glass-strong pointer-events-none absolute top-0 rounded-[10px] px-2.5 py-1.5 text-caption transition-opacity",
            shown === null ? "opacity-0" : "opacity-100",
          )}
          style={shown === null ? { left: 0 } : { left: `clamp(0px, calc(${((PAD.left + band * shown + band / 2) / W) * 100}% - 70px), calc(100% - 140px))` }}
        >
          {shown !== null && points[shown] && (
            <>
              <span className="block text-body font-semibold text-fg tabular-nums">{points[shown].value.toLocaleString("en")}</span>
              <span className="block text-micro text-fg-3">Week of {weekLabel(points[shown].week)}</span>
            </>
          )}
        </div>
      </div>
      <details className="mt-3 text-caption">
        <summary className="cursor-pointer text-fg-3 select-none hover:text-fg">Show as table</summary>
        <table className="mt-2 w-full text-left">
          <thead><tr className="text-fg-3"><th className="py-1 font-medium">Week of</th><th className="py-1 text-right font-medium">{noun[1][0].toUpperCase() + noun[1].slice(1)}</th></tr></thead>
          <tbody className="tabular-nums">
            {points.map((p) => (
              <tr key={p.week} className="border-t border-line"><td className="py-1 text-fg-2">{weekLabel(p.week)}</td><td className="py-1 text-right font-medium">{p.value.toLocaleString("en")}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}

/* ─── groups ───────────────────────────────────────────────────────────── */

const CLUB_STATUS: Record<string, string> = { pending: "Waiting for review", under_review: "In review", verified: "Verified", rejected: "Not approved", suspended: "Suspended" };

function Groups({ groups }: { groups: DashboardGroup[] }) {
  const me = useUser();
  return (
    <section aria-labelledby="dash-groups">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id="dash-groups" className="text-lg font-semibold">Your clubs and communities</h2>
        {groups.length > 0 && <ButtonLink href="/communities/new" size="sm" variant="ghost"><Hash className="size-4" /> New community</ButtonLink>}
      </div>
      {groups.length === 0 ? (
        <Card>
          <Empty
            icon={<LayoutDashboard />}
            title="You don't run a club or community yet"
            text="Start a community around something you love, or register your club. Members, requests and events will show up here."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ButtonLink href="/communities/new"><Hash className="size-4" /> Start a community</ButtonLink>
                {!me.isMinor && <ButtonLink href="/clubs/apply" variant="secondary"><BadgeCheck className="size-4" /> Register a club</ButtonLink>}
              </div>
            }
          />
        </Card>
      ) : (
        <Card className="divide-y divide-line overflow-hidden">
          {groups.map((g, i) => (
            <div key={`${g.kind}:${g.id}`} className="reveal flex flex-wrap items-center gap-x-4 gap-y-2 py-4" style={{ ["--i" as string]: i }}>
              <span className="flex size-10 shrink-0 items-center justify-center text-accent">{g.kind === "club" ? <ShieldCheck className="size-5" /> : <Hash className="size-5" />}</span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <Link href={g.kind === "club" ? `/clubs/${g.slug}` : `/communities/${g.slug}`} className="truncate font-semibold hover:underline">{g.name}</Link>
                  <Badge>{g.kind === "club" ? "Club" : "Community"} · {g.role}</Badge>
                  {g.kind === "club" ? (
                    <Badge tone={g.status === "verified" ? (g.planActive ? "success" : "warning") : g.status === "rejected" || g.status === "suspended" ? "danger" : "neutral"}>
                      {CLUB_STATUS[g.status] ?? g.status}{g.status === "verified" ? (g.planActive ? " · listed" : " · plan not active") : ""}
                    </Badge>
                  ) : (
                    <Badge>{g.status === "private" ? "Private" : "Public"}</Badge>
                  )}
                </p>
                <p className="mt-1 text-caption text-fg-3">
                  {g.members.toLocaleString("en")} {g.members === 1 ? "member" : "members"} · +{g.newMembers30} in 30 days · {g.upcomingEvents} upcoming {g.upcomingEvents === 1 ? "event" : "events"}
                </p>
              </div>
              {g.pending > 0 && (
                <Link href={g.manageHref} className="press inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3 text-caption font-semibold text-on-accent">
                  {g.pending} {g.pending === 1 ? "request" : "requests"}
                </Link>
              )}
              <ButtonLink href={g.manageHref} size="sm" variant="secondary">Manage <ArrowRight className="size-4" /></ButtonLink>
            </div>
          ))}
        </Card>
      )}
    </section>
  );
}

/* ─── events (meter list) ──────────────────────────────────────────────── */

function Events({ events, runsGroups }: { events: Dashboard["events"]; runsGroups: boolean }) {
  return (
    <section aria-labelledby="dash-events" className="min-w-0">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id="dash-events" className="text-lg font-semibold">Upcoming events</h2>
        {runsGroups && <ButtonLink href="/events/new" size="sm" variant="ghost"><CalendarPlus className="size-4" /> New event</ButtonLink>}
      </div>
      <Card>
        {events.length === 0 ? (
          <Empty icon={<CalendarDays />} title="No upcoming events" text={runsGroups ? "Plan a meetup for your members: sign-ups show up here." : "Events belong to a club or community you run."} />
        ) : (
          <ul className="divide-y divide-line">
            {events.map((e) => {
              const share = e.capacity ? Math.min(1, e.registered / e.capacity) : null;
              return (
                <li key={e.id}>
                  <Link href={`/events/${e.id}`} className="block rounded-[14px] p-3 transition-colors hover:bg-surface-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 truncate font-medium">{e.title}</p>
                      <p className="shrink-0 text-caption font-semibold tabular-nums">
                        {e.registered.toLocaleString("en")}{e.capacity ? <span className="font-normal text-fg-3"> / {e.capacity.toLocaleString("en")}</span> : <span className="font-normal text-fg-3"> signed up</span>}
                      </p>
                    </div>
                    <p className="mt-0.5 truncate text-micro text-fg-3">{dateTime(e.startsAt)}{e.group ? ` · ${e.group}` : ""}</p>
                    {share !== null && (
                      <div
                        className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]"
                        role="meter"
                        aria-valuemin={0}
                        aria-valuemax={e.capacity!}
                        aria-valuenow={e.registered}
                        aria-label={`${e.registered} of ${e.capacity} places taken`}
                      >
                        <div className={cn("h-full rounded-full", share >= 1 ? "bg-warning" : "bg-accent")} style={{ width: `${share * 100}%` }} />
                      </div>
                    )}
                    {share !== null && share >= 1 && <p className="mt-1 text-micro font-medium text-warning">Full</p>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}

/* ─── recent activity ──────────────────────────────────────────────────── */

const ACTIVITY: Record<DashboardActivity["kind"], { icon: ReactNode; verb: string }> = {
  joined: { icon: <UserPlus />, verb: "joined" },
  requested: { icon: <Users />, verb: "asked to join" },
  registered: { icon: <CalendarDays />, verb: "signed up for" },
  commented: { icon: <MessageCircle />, verb: "commented on" },
};

function Activity({ items }: { items: DashboardActivity[] }) {
  return (
    <section aria-labelledby="dash-activity" className="min-w-0">
      <h2 id="dash-activity" className="mb-3 text-lg font-semibold">Recent activity</h2>
      <Card>
        {items.length === 0 ? (
          <Empty icon={<Sparkles />} title="Nothing new yet" text="New members, join requests, event sign-ups and comments on your posts appear here." />
        ) : (
          <ul>
            {items.map((a, i) => (
              <li key={`${a.kind}:${a.at}:${i}`}>
                <Link href={a.href} className="flex items-start gap-3 rounded-[14px] p-3 transition-colors hover:bg-surface-2">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center text-fg-2 [&_svg]:size-4">{ACTIVITY[a.kind].icon}</span>
                  <span className="min-w-0 flex-1 text-callout">
                    <strong className="font-semibold">@{a.who}</strong> {a.kind === "commented" ? "commented on your post" : ACTIVITY[a.kind].verb}{" "}
                    {a.kind !== "commented" && <strong className="font-semibold">{a.target}</strong>}
                    {a.kind === "commented" && <span className="block truncate text-caption text-fg-3">“{a.target}”</span>}
                  </span>
                  <span className="shrink-0 text-micro text-fg-3">{timeAgo(a.at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

/* ─── top posts ────────────────────────────────────────────────────────── */

function TopPosts({ posts }: { posts: Dashboard["topPosts"] }) {
  return (
    <section aria-labelledby="dash-posts">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id="dash-posts" className="text-lg font-semibold">Your top posts</h2>
        <span className="text-caption text-fg-3">Last 90 days</span>
      </div>
      <Card>
        {posts.length === 0 ? (
          <Empty icon={<PenLine />} title="No posts in the last 90 days" text="Share something: how people respond to it shows up here." action={<ButtonLink href="/create">Create a post</ButtonLink>} />
        ) : (
          <>
          <ul className="divide-y divide-line sm:hidden">
            {posts.map((p) => (
              <li key={p.id}>
                <Link href={`/post/${p.id}`} className="block rounded-[14px] p-3 transition-colors hover:bg-surface-2">
                  <span className="block truncate font-medium">{p.excerpt || "Photo or video post"}</span>
                  <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-caption text-fg-2 tabular-nums">
                    <span>{compact(p.views)} {p.views === 1 ? "view" : "views"}</span>
                    <span>{compact(p.likes)} {p.likes === 1 ? "like" : "likes"}</span>
                    <span>{compact(p.comments)} {p.comments === 1 ? "comment" : "comments"}</span>
                    <span>{compact(p.saves)} {p.saves === 1 ? "save" : "saves"}</span>
                    <span>{compact(p.shares)} {p.shares === 1 ? "share" : "shares"}</span>
                  </span>
                  <span className="mt-0.5 block text-micro text-fg-3">{timeAgo(p.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <table className="hidden w-full text-left text-callout sm:table">
            <thead>
              <tr className="text-caption text-fg-3">
                <th className="w-[44%] px-3 py-2 font-medium">Post</th>
                <th className="px-2 py-2 text-right font-medium">Views</th>
                <th className="px-2 py-2 text-right font-medium">Likes</th>
                <th className="px-2 py-2 text-right font-medium">Comments</th>
                <th className="px-2 py-2 text-right font-medium">Saves</th>
                <th className="px-3 py-2 text-right font-medium">Shares</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {posts.map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <td className="max-w-0 px-3 py-2.5">
                    <Link href={`/post/${p.id}`} className="block truncate font-medium hover:underline">{p.excerpt || "Photo or video post"}</Link>
                    <span className="text-micro text-fg-3">{timeAgo(p.createdAt)}</span>
                  </td>
                  <td className="px-2 py-2.5 text-right">{compact(p.views)}</td>
                  <td className="px-2 py-2.5 text-right">{compact(p.likes)}</td>
                  <td className="px-2 py-2.5 text-right">{compact(p.comments)}</td>
                  <td className="px-2 py-2.5 text-right">{compact(p.saves)}</td>
                  <td className="px-3 py-2.5 text-right">{compact(p.shares)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </Card>
    </section>
  );
}

/* ─── plan ─────────────────────────────────────────────────────────────── */

function PlanCard({ plan, clubs }: { plan: Dashboard["plan"]; clubs: DashboardGroup[] }) {
  const limit = plan.postsPerWeek;
  return (
    <section aria-labelledby="dash-plan">
      <h2 id="dash-plan" className="mb-3 text-lg font-semibold">Subscription</h2>
      <Card className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <div>
          <p className="flex items-center gap-2 font-semibold">
            <Sparkles className="size-4 text-accent" /> {plan.name} plan
            <span className="font-normal text-fg-3">· {plan.priceCents > 0 ? `${formatEuro(plan.priceCents)} per month` : "free"}</span>
          </p>
          <p className="mt-1 text-callout text-fg-2">
            {limit === null ? `Unlimited posts · ${plan.postsThisWeek} this week` : `${Math.min(plan.postsThisWeek, limit)} of ${limit} posts used this week`}
          </p>
          {limit !== null && (
            <div className="mt-2 h-1.5 max-w-xs overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]" role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(plan.postsThisWeek, limit)} aria-label="Posts used this week">
              <div className={cn("h-full rounded-full", plan.postsThisWeek >= limit ? "bg-warning" : "bg-accent")} style={{ width: `${Math.min(1, plan.postsThisWeek / limit) * 100}%` }} />
            </div>
          )}
          {clubs.length > 0 && (
            <ul className="mt-3 space-y-1 text-caption text-fg-2">
              {clubs.map((c) => (
                <li key={c.id}>
                  <strong className="font-semibold text-fg">{c.name}</strong>: Club plan {c.planActive ? "active" : c.status === "verified" ? "not active, so the club isn't listed publicly" : "starts after verification"}
                </li>
              ))}
            </ul>
          )}
        </div>
        <ButtonLink href="/premium" variant="secondary">See plans <ArrowRight className="size-4" /></ButtonLink>
      </Card>
    </section>
  );
}
