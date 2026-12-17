"use client";

import Link from "next/link";
import useSWRInfinite from "swr/infinite";
import {
  AtSign, BadgeCheck, Bell, BellRing, CalendarDays, CalendarX2, CheckCheck, CreditCard, Flag, Hash, Heart, MessageCircle, Rocket, ShieldAlert, ShieldCheck, Sparkles, UserCheck, UserPlus, Users, MapPin, Globe2, PhoneMissed, Megaphone, LifeBuoy, Lightbulb,
} from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Avatar, Button, Empty, ErrorState, Skeleton } from "@/components/ui/core";
import { CoinIcon } from "@/components/coin";
import { useBadges } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { FEEDBACK_STATUSES, type FeedbackStatus } from "@/lib/feedback";
import { dateTime, timeAgo } from "@/lib/format";
import type { NotificationItem } from "@/lib/types";

type Page = { items: NotificationItem[]; nextOffset: number | null };

function describe(n: NotificationItem): { icon: React.ReactNode; text: React.ReactNode; href: string | null; tone?: "accent" | "danger" | "success" } {
  const who = <strong className="font-semibold">{n.actor?.nickname ?? "Someone"}</strong>;
  const d = n.data as Record<string, string | number | boolean | undefined>;
  const title = d.title ? <strong className="font-semibold">{String(d.title)}</strong> : null;
  const slug = d.slug ? String(d.slug) : null;
  switch (n.type) {
    case "friend_request": return { icon: <UserPlus />, text: <>{who} sent you a friend request</>, href: "/friends?tab=requests" };
    case "friend_accepted": return { icon: <UserCheck />, text: <>{who} accepted your friend request</>, href: n.actor ? `/u/${n.actor.nickname}` : null, tone: "success" };
    case "follow": return { icon: <AtSign />, text: <>{who} started following you</>, href: n.actor ? `/u/${n.actor.nickname}` : null };
    case "like": return { icon: <Heart />, text: <>{who} liked your post</>, href: `/post/${n.entityId}`, tone: "danger" };
    case "comment": return { icon: <MessageCircle />, text: <>{who} commented: &ldquo;{String(d.preview ?? "")}&rdquo;</>, href: `/post/${n.entityId}` };
    case "reply": return { icon: <MessageCircle />, text: <>{who} replied: &ldquo;{String(d.preview ?? "")}&rdquo;</>, href: `/post/${n.entityId}` };
    case "application": return { icon: <Users />, text: <>{who} wants to join {title ?? "your team"}</>, href: `/post/${n.entityId}#applications` };
    case "application_accepted": return { icon: <UserCheck />, text: <>{who} accepted you into {title ?? "the team"}. Say hi in the team chat!</>, href: `/chats/${n.entityId}`, tone: "success" };
    case "application_declined": return { icon: <Users />, text: <>Your application for {title ?? "a team"} wasn&apos;t accepted this time</>, href: `/post/${n.entityId}` };
    case "participant_left": return { icon: <Users />, text: <>{who} left {title ?? "your activity"}. The spot is open again.</>, href: `/post/${n.entityId}` };
    case "group_added": return { icon: <Users />, text: <>{who} added you to {title ?? "a group"}</>, href: `/chats/${n.entityId}` };
    case "club_status": {
      if (d.staff) return { icon: <ShieldAlert />, text: <>Club <strong className="font-semibold">{String(d.name)}</strong> needs verification ({String(d.status).replace("_", " ")})</>, href: `/admin/clubs/${n.entityId}`, tone: "accent" };
      if (d.role) return { icon: <ShieldCheck />, text: <>You are now a manager of <strong className="font-semibold">{String(d.name)}</strong></>, href: slug ? `/clubs/${slug}` : null };
      const s = String(d.status);
      const label = s === "verified" ? "is verified" : s === "under_review" ? "is being reviewed" : s === "needs_info" ? "needs more information for verification" : s === "rejected" ? "was not approved" : s === "suspended" ? "was suspended" : `is ${s}`;
      return { icon: <BadgeCheck />, text: <>Your club <strong className="font-semibold">{String(d.name)}</strong> {label}{d.reason ? `: ${String(d.reason)}` : ""}</>, href: slug ? `/clubs/${slug}/manage` : null, tone: s === "verified" ? "success" : s === "rejected" || s === "suspended" ? "danger" : "accent" };
    }
    case "friend_match": return { icon: <Globe2 />, text: <>Planet found a match: {who}. Say hi and decide if you want to be friends.</>, href: "/friends", tone: "accent" };
    case "call_missed": return { icon: <PhoneMissed />, text: <>Missed {d.kind === "video" ? "video" : "voice"} call from {who}</>, href: n.entityId ? `/chats/${n.entityId}` : null, tone: "danger" };
    case "club_request": return { icon: <ShieldCheck />, text: <>{who} asked to join <strong className="font-semibold">{String(d.name)}</strong></>, href: slug ? `/clubs/${slug}/manage#requests` : null, tone: "accent" };
    case "club_approved": return { icon: <ShieldCheck />, text: <>You&apos;re in! Welcome to <strong className="font-semibold">{String(d.name)}</strong></>, href: slug ? `/clubs/${slug}` : null, tone: "success" };
    case "club_announcement": return { icon: <Megaphone />, text: <><strong className="font-semibold">{String(d.name)}</strong> posted an announcement{d.preview ? <>: &ldquo;{String(d.preview)}&rdquo;</> : null}</>, href: `/post/${n.entityId}` };
    case "invite": {
      const kind = String(d.targetType);
      if (kind === "event") return { icon: <CalendarDays />, text: <>{who} invited you to {title ?? "an event"}</>, href: `/events/${n.entityId}`, tone: "accent" };
      const name = <strong className="font-semibold">{String(d.name)}</strong>;
      return { icon: kind === "club" ? <ShieldCheck /> : <Hash />, text: <>{who} invited you to join {name}</>, href: slug ? `/${kind === "club" ? "clubs" : "communities"}/${slug}` : null, tone: "accent" };
    }
    case "support_request": return { icon: <LifeBuoy />, text: <>{who} reported a problem</>, href: "/admin/support", tone: "accent" };
    case "club_join": return { icon: <ShieldCheck />, text: <>{who} joined <strong className="font-semibold">{String(d.name)}</strong></>, href: slug ? `/clubs/${slug}` : null };
    case "community_request": return { icon: <Hash />, text: <>{who} asked to join <strong className="font-semibold">{String(d.name)}</strong></>, href: slug ? `/communities/${slug}?manage=1` : null };
    case "community_approved": return { icon: <Hash />, text: <>You&apos;re in! Welcome to <strong className="font-semibold">{String(d.name)}</strong></>, href: slug ? `/communities/${slug}` : null, tone: "success" };
    case "community_role": return { icon: <Hash />, text: <>You are now a moderator of <strong className="font-semibold">{String(d.name)}</strong></>, href: slug ? `/communities/${slug}` : null };
    case "event_registration": return { icon: <CalendarDays />, text: <>{who} registered for {title}</>, href: `/events/${n.entityId}` };
    case "event_cancelled": return { icon: <CalendarX2 />, text: <>{title} was cancelled{d.reason ? `: ${String(d.reason)}` : ""}</>, href: `/events/${n.entityId}`, tone: "danger" };
    case "event_updated": return { icon: <CalendarDays />, text: <>{title} was updated. Check the new details.</>, href: `/events/${n.entityId}` };
    case "event_reminder": return {
      icon: <BellRing />,
      text: d.kind === "hour"
        ? <>Starting in about an hour: {title}</>
        : <>Reminder: {title} starts {d.startsAt ? dateTime(String(d.startsAt), { weekday: "long" }) : "soon"}</>,
      href: `/events/${n.entityId}`,
      tone: "accent",
    };
    case "venue_status":
      if (d.staff) return { icon: <MapPin />, text: <>Event venue to review: {title}</>, href: "/admin/events", tone: "accent" };
      return { icon: <MapPin />, text: <>The venue for {title} was {String(d.status)}{d.reason ? `: ${String(d.reason)}` : ""}</>, href: `/events/${n.entityId}`, tone: d.status === "approved" ? "success" : "danger" };
    case "content_removed": return { icon: <Flag />, text: <>Your {String(d.kind ?? "content")}{d.title ? <> &ldquo;{String(d.title)}&rdquo;</> : null} was removed for breaking our guidelines{d.reason ? `: ${String(d.reason)}` : ""}</>, href: "/legal/guidelines", tone: "danger" };
    case "account_status":
      if (typeof d.kind === "string" && d.kind.startsWith("verification_")) {
        const why = d.reason ? `: ${String(d.reason)}` : "";
        if (d.kind === "verification_approved") return { icon: <ShieldCheck />, text: <>You&apos;re approved for offline activities and events</>, href: "/safety", tone: "success" };
        if (d.kind === "verification_retry") return { icon: <ShieldAlert />, text: <>Please verify your identity again{why}</>, href: "/safety", tone: undefined };
        return { icon: <ShieldAlert />, text: <>{d.kind === "verification_revoked" ? "Your approval for offline activities was revoked" : "Your verification wasn't approved"}{why}</>, href: "/safety", tone: "danger" };
      }
      return d.status === "active"
        ? { icon: <ShieldCheck />, text: <>Your account is active again</>, href: null, tone: "success" }
        : { icon: <ShieldAlert />, text: <>Your account was suspended{d.days ? ` for ${d.days} days` : ""}{d.reason ? `: ${String(d.reason)}` : ""}</>, href: "/legal/guidelines", tone: "danger" };
    case "subscription": return { icon: <Sparkles />, text: d.active ? <>Your {String(d.plan ?? "")} plan is active. Enjoy!</> : <>Your {String(d.plan ?? "")} plan has ended</>, href: "/settings?tab=subscription", tone: d.active ? "success" : undefined };
    case "guardian_consent":
      return d.status === "granted"
        ? { icon: <ShieldCheck />, text: <>Your parent or guardian confirmed your account. Friends, chats and posting are unlocked.</>, href: "/friends", tone: "success" }
        : { icon: <ShieldAlert />, text: <>Your parent or guardian declined. Your account stays locked; you can ask them again from the banner at the top.</>, href: null, tone: "danger" };
    case "payment_failed": return { icon: <CreditCard />, text: <>A payment for your {String(d.plan ?? "")} plan failed. Please update your payment method.</>, href: "/settings?tab=subscription", tone: "danger" };
    case "promotion": return { icon: <Rocket />, text: <>Your post is promoted for {String(d.days)} {Number(d.days) === 1 ? "day" : "days"}</>, href: `/post/${n.entityId}`, tone: "success" };
    case "coins_reward": {
      const n = `${Number(d.coins).toLocaleString("en")} Coins`;
      const note = d.note ? <>: “{String(d.note)}”</> : null;
      if (d.source === "team") return { icon: <CoinIcon />, text: <>The TOGETHER team added {n}{note}</>, href: "/shop?tab=coins", tone: "success" };
      if (d.source === "refund") return { icon: <CoinIcon />, text: <>Your purchase of {String(d.item ?? "an item")} was refunded. {n} are back</>, href: "/shop?tab=coins", tone: "success" };
      return { icon: <CoinIcon />, text: <>{n} arrived with your {String(d.plan ?? "").toUpperCase()} plan</>, href: "/shop?tab=coins", tone: "success" };
    }
    case "coins_reversed":
      if (d.source === "team") return { icon: <CoinIcon />, text: <>The TOGETHER team removed {Number(d.coins).toLocaleString("en")} Coins{d.note ? <>: “{String(d.note)}”</> : null}</>, href: "/shop?tab=coins" };
      return { icon: <CoinIcon />, text: <>A payment was refunded, so {Number(d.coins).toLocaleString("en")} Coins went back with it</>, href: "/shop?tab=coins" };
    case "feedback_update": {
      const status = FEEDBACK_STATUSES[d.status as FeedbackStatus]?.label.toLowerCase();
      return { icon: <Lightbulb />, text: d.reply ? <>The team answered your feedback{d.title ? <> {title}</> : null}</> : <>Your feedback{d.title ? <> {title}</> : null} is now {status ?? "updated"}</>, href: "/feedback", tone: "accent" };
    }
    case "report_update": return { icon: <Flag />, text: d.outcome === "action_taken" ? <>Thanks for your report. We took action.</> : <>We reviewed your report and found no violation.</>, href: null };
    default: return { icon: <Bell />, text: <>New activity</>, href: null };
  }
}

/** Day buckets for the list, in the reader's own time zone. */
function bucket(iso: string): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const t = new Date(iso).getTime();
  if (t >= today) return "Today";
  if (t >= today - 86_400_000) return "Yesterday";
  if (t >= today - 6 * 86_400_000) return "This week";
  return "Earlier";
}

function groupByDay(items: NotificationItem[]) {
  const groups: { label: string; items: NotificationItem[] }[] = [];
  for (const n of items) {
    const label = bucket(n.createdAt);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(n);
    else groups.push({ label, items: [n] });
  }
  return groups;
}

export default function NotificationsPage() {
  const toast = useToast();
  const { refresh, badges } = useBadges();
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<Page>((i, prev) => (prev && prev.nextOffset === null ? null : `/api/notifications?offset=${i === 0 ? 0 : prev!.nextOffset}`));
  const items = data?.flatMap((p) => p.items) ?? [];
  const hasMore = !!data && data[data.length - 1]?.nextOffset !== null;
  const markAll = async () => {
    try {
      await api("/api/notifications", { body: { all: true } });
      await mutate();
      refresh();
    } catch (e) {
      toast.error(e);
    }
  };
  const open = (n: NotificationItem) => {
    if (n.readAt) return;
    api("/api/notifications", { body: { ids: [n.id] } }).then(() => { refresh(); mutate(); }).catch(() => null);
  };
  return (
    <>
      <PageHeader width="sm" title="Notifications" subtitle={badges.notifications > 0 ? `${badges.notifications} unread` : undefined} actions={badges.notifications > 0 ? <Button size="sm" variant="ghost" onClick={markAll}><CheckCheck className="size-4" /> Mark all read</Button> : undefined} />
      <PageBody width="sm">
        {isLoading ? (
          <div role="status" aria-label="Loading notifications" className="frame divide-y divide-line overflow-hidden">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3.5">
                <Skeleton className="size-11 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2"><Skeleton className="h-4 w-4/5" /><Skeleton className="h-3 w-16" /></div>
              </div>
            ))}
          </div>
        ) : error ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : items.length === 0 ? (
          <Empty icon={<Bell />} title="Nothing yet" text="Likes, comments, friend requests and updates from your clubs show up here." />
        ) : (
          <div className="space-y-6">
            {groupByDay(items).map((g, gi) => (
              <section key={g.label} aria-labelledby={`notif-day-${gi}`}>
                <h2 id={`notif-day-${gi}`} className="section-label mb-2 px-1">{g.label}</h2>
                <div className="notification-list surface divide-y divide-line overflow-hidden rounded-[var(--radius-card)]">
                  {g.items.map((n) => {
                    const d = describe(n);
                    const body = (
                      <>
                        <span className="relative shrink-0">
                          {n.actor ? (
                            <Avatar src={n.actor.avatarUrl} name={n.actor.nickname} size={44} />
                          ) : (
                            <span className={cn("flex size-11 items-center justify-center rounded-full [&_svg]:size-5", d.tone === "danger" ? "bg-danger-soft text-danger" : d.tone === "success" ? "bg-success-soft text-success" : "bg-accent-soft text-accent")}>{d.icon}</span>
                          )}
                          {n.actor && (
                            <span className={cn("absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full border-2 border-surface text-white [&_svg]:size-3", d.tone === "danger" ? "bg-danger" : d.tone === "success" ? "bg-success" : "bg-accent")}>{d.icon}</span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-callout leading-snug break-words">{d.text}</span>
                          <span className="mt-0.5 block text-micro text-fg-3">{timeAgo(n.createdAt)}</span>
                        </span>
                        {!n.readAt && <span className="size-2 shrink-0 rounded-full bg-accent shadow-[0_0_0_3px_var(--accent-soft)]"><span className="sr-only">Unread</span></span>}
                      </>
                    );
                    const cls = cn("reveal flex items-center gap-3 px-4 py-4 transition-colors duration-150", !n.readAt && "bg-[color-mix(in_srgb,var(--accent)_6%,transparent)]", d.href && "hover:bg-[color-mix(in_srgb,var(--fg)_4%,transparent)]");
                    return d.href ? (
                      <Link key={n.id} href={d.href} className={cls} onClick={() => open(n)}>{body}</Link>
                    ) : (
                      <button key={n.id} type="button" className={cn(cls, "w-full text-left")} onClick={() => open(n)}>{body}</button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
        {hasMore && <div className="mt-4 flex justify-center"><Button variant="secondary" onClick={() => setSize(size + 1)}>Load more</Button></div>}
      </PageBody>
    </>
  );
}
