"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { CalendarDays, CalendarPlus, Flag, Hash, Lock, LogOut, Megaphone, MoreHorizontal, Settings2, ShieldOff, Users, Volume2, VolumeX, Ban, UserMinus, ShieldCheck, Crown, PenSquare } from "lucide-react";
import { playSound } from "@/lib/sound";
import { PageBody, PageHeader } from "@/components/shell";
import { Avatar, Badge, Button, ButtonLink, Card, Empty, ErrorState, InterestIcon, Notice, PlanBadge, SectionTitle, Skeleton, Tabs } from "@/components/ui/core";
import { Confirm, Menu } from "@/components/ui/overlay";
import { ActivityLabel, EventCard } from "@/components/groups";
import { PostCard } from "@/components/post/post-card";
import { ReportDialog, type ReportTarget } from "@/components/report";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { compact, hueOf, tonalTile } from "@/lib/format";
import { AGE_POLICIES } from "@/lib/constants";
import type { EventItem, Post } from "@/lib/types";
import { ManagePanel } from "./manage";
import type { CommunityMember, CommunityResponse } from "./types";
import { InviteButton } from "@/components/invite";

type Tab = "channels" | "posts" | "events" | "members" | "about" | "manage";

export function CommunityView({ slug, initialTab }: { slug: string; initialTab: string | null }) {
  const { data, error, isLoading, mutate } = useSWR<CommunityResponse>(`/api/communities/${slug}`);
  if (isLoading) return <><PageHeader title="Community" back /><PageBody><Skeleton className="h-48 rounded-card" /></PageBody></>;
  if (error || !data) {
    return (
      <>
        <PageHeader title="Community" back />
        <PageBody>
          {error instanceof ApiError && error.status === 404 ? <Empty icon={<ShieldOff />} title="Community not available" action={<ButtonLink href="/communities" variant="soft">All communities</ButtonLink>} /> : <ErrorState error={error} retry={() => mutate()} />}
        </PageBody>
      </>
    );
  }
  return <CommunityBody d={data} initialTab={initialTab} reload={() => mutate()} />;
}

function CommunityBody({ d, initialTab, reload }: { d: CommunityResponse; initialTab: string | null; reload: () => void }) {
  const { community: c, channels } = d;
  const toast = useToast();
  const isMod = c.myRole === "owner" || c.myRole === "moderator";
  const tabs: { value: Tab; label: string; count?: number }[] = c.canRead
    ? [
        { value: "channels", label: "Channels" },
        { value: "posts", label: "Posts" },
        { value: "events", label: "Events" },
        { value: "members", label: "Members" },
        { value: "about", label: "About" },
        ...(isMod ? [{ value: "manage" as Tab, label: "Manage", count: c.pendingRequests || undefined }] : []),
      ]
    : [{ value: "about", label: "About" }];
  const [tab, setTab] = useState<Tab>(tabs.some((t) => t.value === initialTab) ? (initialTab as Tab) : tabs[0].value);
  const [busy, setBusy] = useState(false);
  const [leave, setLeave] = useState(false);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const hue = hueOf(c.name);
  const join = async () => {
    setBusy(true);
    try {
      const r = await api<{ status: string }>(`/api/communities/${c.slug}/join`, { method: "POST" });
      if (r.status !== "pending") playSound("community"); // the toast's own chime is skipped by the 240 ms throttle
      toast.success(r.status === "pending" ? "Request sent. The moderators will review it." : `Welcome to ${c.name}`);
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader kind="Community" back="/communities" />
      <PageBody>
        {c.status === "suspended" && <Notice tone="danger" className="mb-4">This community is suspended by the TOGETHER team and hidden from others.</Notice>}
        <Card hero>
          <div className="flex flex-wrap items-start gap-4">
            <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-[22px] shadow-[var(--shadow-card)] ring-1 ring-[var(--card-edge)]" style={c.avatarUrl ? undefined : tonalTile(hue)}>
              {c.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.avatarUrl} alt="" className="size-full object-cover" />
              ) : c.category ? <InterestIcon name={c.category.icon} className="size-9" /> : <Hash className="size-9" />}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-2 font-display text-title-1 font-bold">{c.name}{c.visibility === "private" && <Lock className="size-5 text-fg-3" aria-label="Private" />}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-callout text-fg-2">
                <span className="inline-flex items-center gap-1"><Users className="size-4" />{compact(c.memberCount)} {c.memberCount === 1 ? "member" : "members"}</span>
                <ActivityLabel c={c} className="gap-1 [&_svg]:size-4" />
                {c.category && <span>{c.category.name}</span>}
                <span>{c.visibility === "private" ? "Private" : "Public"}</span>
                {c.agePolicy !== "all_ages" && <Badge tone="warning">{AGE_POLICIES[c.agePolicy].label}</Badge>}
              </p>
              {c.description && <p className="mt-3 line-clamp-3 text-body text-fg-2">{c.description}</p>}
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              {c.myStatus === "active" ? (
                isMod ? <Button variant="secondary" onClick={() => setTab("manage")}><Settings2 className="size-4" /> Manage</Button> : <Button variant="secondary" onClick={() => setLeave(true)}>Joined</Button>
              ) : c.myStatus === "pending" ? (
                <Button variant="secondary" onClick={() => setLeave(true)}>Requested</Button>
              ) : c.myStatus === "banned" ? (
                <Badge tone="danger">Banned</Badge>
              ) : (
                <Button variant="accent" loading={busy} onClick={join} className="flex-1 sm:flex-none">{c.visibility === "private" ? "Request to join" : "Join"}</Button>
              )}
              {c.myStatus === "active" && <InviteButton type="community" id={c.id} />}
              <Menu
                trigger={(p) => <Button {...p} variant="secondary" size="icon" aria-label="More"><MoreHorizontal className="size-5" /></Button>}
                items={[
                  { label: "Leave community", icon: <LogOut />, onSelect: () => setLeave(true), hidden: c.myStatus !== "active" || c.myRole === "owner" },
                  { label: "Report community", icon: <Flag />, onSelect: () => setReport({ type: "community", id: c.id, label: c.name }), danger: true, hidden: isMod },
                ]}
              />
            </div>
          </div>
        </Card>

        <Tabs value={tab} onChange={setTab} items={tabs} className="mt-6 mb-4 max-w-full overflow-x-auto scrollbar-none" />

        {!c.canRead && (
          <Notice icon={<Lock />} className="mb-4">This community is private. Request to join to see its channels, posts and events.</Notice>
        )}
        {tab === "channels" && (
          <Card className="divide-y divide-line">
            {channels.map((ch) => (
              <Link key={ch.id} href={`/communities/${c.slug}/c/${ch.id}`} className="row-hover flex items-center gap-3 py-3.5">
                <span className="flex w-7 items-center text-fg-2">{ch.kind === "voice" ? <Volume2 className="size-5" /> : ch.kind === "announcements" ? <Megaphone className="size-5" /> : <Hash className="size-5" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{ch.kind === "voice" ? ch.name : `#${ch.name}`}</span>
                  {ch.topic && <span className="block truncate text-caption text-fg-3">{ch.topic}</span>}
                </span>
                {ch.kind === "voice" && ch.voiceCount > 0 && <Badge tone="success"><Volume2 className="size-3" />{ch.voiceCount} in voice</Badge>}
                {ch.unread > 0 && <span className="min-w-[22px] rounded-full bg-accent px-1.5 text-center text-micro leading-[22px] font-semibold text-on-accent">{ch.unread > 99 ? "99+" : ch.unread}</span>}
              </Link>
            ))}
            {!channels.length && <p className="text-callout text-fg-2">No channels yet.</p>}
          </Card>
        )}
        {tab === "posts" && <CommunityPosts slug={c.slug} communityId={c.id} isMod={isMod} canPost={c.myStatus === "active" && (isMod || c.postPolicy !== "moderators")} />}
        {tab === "events" && <CommunityEvents communityId={c.id} isMod={isMod} />}
        {tab === "members" && <Members slug={c.slug} myRole={c.myRole} />}
        {tab === "about" && (
          <Card className="space-y-5">
            <div>
              <SectionTitle>About</SectionTitle>
              <p className="text-body break-words whitespace-pre-wrap text-fg-2">{c.description || "No description yet."}</p>
            </div>
            <div>
              <SectionTitle>How we meet</SectionTitle>
              <p className="text-body text-fg-2">{meetingText(c)}</p>
              {c.activityType && c.activityType !== "online" && (
                <p className="mt-1.5 text-caption text-fg-3">Meetups take place in public venues. The exact place is shown only to registered, verified participants.</p>
              )}
            </div>
            <div>
              <SectionTitle>Rules</SectionTitle>
              <p className="text-body break-words whitespace-pre-wrap text-fg-2">{c.rules || "Follow the TOGETHER community guidelines."}</p>
              <Link href="/legal/guidelines" className="mt-2 inline-block text-callout font-semibold text-accent">Community guidelines</Link>
            </div>
            <p className="text-caption text-fg-3">Created {new Date(c.createdAt).toLocaleDateString("en-GB", { month: "long", year: "numeric" })} · {AGE_POLICIES[c.agePolicy].description}</p>
          </Card>
        )}
        {tab === "manage" && isMod && <ManagePanel d={d} reload={reload} />}
      </PageBody>
      <ReportDialog target={report} onClose={() => setReport(null)} />
      <Confirm
        open={leave}
        onClose={() => setLeave(false)}
        title={c.myStatus === "pending" ? "Withdraw your request?" : `Leave ${c.name}?`}
        confirmLabel={c.myStatus === "pending" ? "Withdraw" : "Leave"}
        danger
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api(`/api/communities/${c.slug}/join`, { method: "DELETE" });
            setLeave(false);
            reload();
          } catch (e) {
            toast.error(e);
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

function CommunityPosts({ slug, communityId, isMod, canPost }: { slug: string; communityId: string; isMod: boolean; canPost: boolean }) {
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<{ items: Post[]; nextOffset: number | null }>((i, prev) => (prev && prev.nextOffset === null ? null : `/api/communities/${slug}/posts?offset=${i === 0 ? 0 : prev!.nextOffset}`));
  const items = data?.flatMap((p) => p.items) ?? [];
  return (
    <div className="space-y-4">
      {(canPost || isMod) && (
        <div className="flex flex-wrap gap-2">
          {canPost && <ButtonLink href={`/create?type=community_post&community=${communityId}`} variant="accent" data-testid="community-new-post"><PenSquare className="size-4" /> New post</ButtonLink>}
          {isMod && <ButtonLink href={`/create?type=community_announcement&community=${communityId}`} variant="soft"><Megaphone className="size-4" /> New announcement</ButtonLink>}
        </div>
      )}
      {isLoading ? <Skeleton className="h-48 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !items.length ? (
        <Empty icon={<Megaphone />} title="No posts yet" text={canPost ? "Start the conversation: share an update, a photo or a question." : "Members' posts and moderators' announcements appear here."} />
      ) : (
        <>
          <div className="post-stack">{items.map((p) => <PostCard key={p.id} post={p} />)}</div>
          {data && data[data.length - 1]?.nextOffset !== null && <div className="flex justify-center"><Button variant="secondary" onClick={() => setSize(size + 1)}>Load more</Button></div>}
        </>
      )}
    </div>
  );
}

function CommunityEvents({ communityId, isMod }: { communityId: string; isMod: boolean }) {
  const { data, error, isLoading, mutate } = useSWR<{ items: EventItem[] }>(`/api/events?communityId=${communityId}`);
  return (
    <div className="space-y-4">
      {isMod && <ButtonLink href={`/events/new?community=${communityId}`} variant="soft"><CalendarPlus className="size-4" /> New event</ButtonLink>}
      {isLoading ? <Skeleton className="h-32 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : !data?.items.length ? (
        <Empty icon={<CalendarDays />} title="No upcoming events" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">{data.items.map((e) => <EventCard key={e.id} event={e} />)}</div>
      )}
    </div>
  );
}

const MUTES = [
  { hours: 1, label: "Mute 1 hour" },
  { hours: 24, label: "Mute 24 hours" },
  { hours: 24 * 7, label: "Mute 7 days" },
];

export function Members({ slug, myRole, status = "active" }: { slug: string; myRole: string | null; status?: "active" | "banned" }) {
  const me = useUser();
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<{ items: CommunityMember[]; canManage: boolean }>(`/api/communities/${slug}/members?status=${status}`);
  const [confirm, setConfirm] = useState<{ m: CommunityMember; action: "ban" | "kick" | "transfer" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const act = async (m: CommunityMember, action: string, hours?: number) => {
    setBusy(true);
    try {
      await api(`/api/communities/${slug}/members`, { method: "PATCH", body: { userId: m.id, action, hours } });
      setConfirm(null);
      mutate();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  if (isLoading) return <Skeleton className="h-40 rounded-card" />;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data?.items.length) return <Empty icon={status === "banned" ? <Ban /> : <Users />} title={status === "banned" ? "Nobody is banned" : "No members"} className="py-8" />;
  const isOwner = myRole === "owner";
  const isMod = isOwner || myRole === "moderator";
  return (
    <>
      <Card className="divide-y divide-line">
        {data.items.map((m) => {
          const muted = m.mutedUntil && new Date(m.mutedUntil).getTime() > now;
          const canAct = isMod && m.id !== me.id && m.role !== "owner" && (isOwner || m.role === "member");
          return (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3">
              <Link href={`/u/${m.nickname}`}><Avatar src={m.avatarUrl} name={m.nickname} size={40} /></Link>
              <div className="min-w-0 flex-1">
                <Link href={`/u/${m.nickname}`} className="flex items-center gap-1.5 truncate font-semibold hover:underline">{m.nickname}<PlanBadge plan={m.plan} /></Link>
                {muted && <p className="text-micro text-warning">Muted until {new Date(m.mutedUntil!).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>}
              </div>
              {m.role === "owner" && <Badge tone="accent"><Crown className="size-3" />Owner</Badge>}
              {m.role === "moderator" && <Badge tone="accent"><ShieldCheck className="size-3" />Moderator</Badge>}
              {status === "banned" && isMod ? (
                <Button size="sm" variant="secondary" onClick={() => act(m, "unban")}>Unban</Button>
              ) : canAct ? (
                <Menu
                  trigger={(p) => <Button {...p} variant="ghost" size="icon" aria-label={`Moderate ${m.nickname}`}><MoreHorizontal className="size-5" /></Button>}
                  items={[
                    ...(muted ? [{ label: "Unmute", icon: <Volume2 />, onSelect: () => act(m, "unmute") }] : MUTES.map((x) => ({ label: x.label, icon: <VolumeX />, onSelect: () => act(m, "mute", x.hours) }))),
                    { label: "Make moderator", icon: <ShieldCheck />, onSelect: () => act(m, "promote"), hidden: !isOwner || m.role !== "member" },
                    { label: "Remove moderator", icon: <ShieldOff />, onSelect: () => act(m, "demote"), hidden: !isOwner || m.role !== "moderator" },
                    { label: "Transfer ownership", icon: <Crown />, onSelect: () => setConfirm({ m, action: "transfer" }), hidden: !isOwner },
                    { label: "Remove from community", icon: <UserMinus />, onSelect: () => setConfirm({ m, action: "kick" }), danger: true },
                    { label: "Ban", icon: <Ban />, onSelect: () => setConfirm({ m, action: "ban" }), danger: true },
                  ]}
                />
              ) : null}
            </div>
          );
        })}
      </Card>
      <Confirm
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm?.action === "ban" ? `Ban ${confirm.m.nickname}?` : confirm?.action === "kick" ? `Remove ${confirm?.m.nickname}?` : `Make ${confirm?.m.nickname} the owner?`}
        text={confirm?.action === "ban" ? "They can't rejoin or read private channels until you unban them." : confirm?.action === "kick" ? "They can join again later." : "You'll become a moderator. Only the new owner can undo this."}
        confirmLabel={confirm?.action === "ban" ? "Ban" : confirm?.action === "kick" ? "Remove" : "Transfer"}
        danger
        loading={busy}
        onConfirm={() => confirm && act(confirm.m, confirm.action)}
      />
    </>
  );
}

const FREQUENCY = { weekly: "Every", biweekly: "Every other", monthly: "Once a month on" } as const;
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function meetingText(c: CommunityResponse["community"]) {
  const type = c.activityType ?? "online";
  const where = type === "online" ? "Online" : `${type === "hybrid" ? "Online and in person" : "In person"}${c.city ? ` in ${c.city}` : ""}`;
  let language = "";
  try {
    if (c.language) language = ` · ${new Intl.DisplayNames(["en"], { type: "language" }).of(c.language) ?? c.language}`;
  } catch { /* unknown code: leave it out */ }
  const sc = c.schedule;
  const when = sc ? ` · ${FREQUENCY[sc.frequency]} ${WEEKDAY[sc.weekday]} at ${sc.time}` : "";
  return where + language + when;
}
