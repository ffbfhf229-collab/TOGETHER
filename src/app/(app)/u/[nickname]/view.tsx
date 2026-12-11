"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import {
  Bookmark, CalendarDays, Check, Flag, Globe2, Languages, Lock, MapPin, MessageCircle, MoreHorizontal, Pencil, Settings, Share2, ShieldBan, ShieldCheck, UserMinus, UserPlus, UserRoundX, Users, X, LayoutGrid, Trophy, Pin,
} from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Avatar, Badge, Button, ButtonLink, Card, Empty, ErrorState, InterestPill, PlanBadge, Skeleton, StaffBadge, Tabs } from "@/components/ui/core";
import { Confirm, Menu, Modal } from "@/components/ui/overlay";
import { PostCard } from "@/components/post/post-card";
import { ReportDialog, type ReportTarget } from "@/components/report";
import { useToast } from "@/components/ui/toast";
import { useStartChat } from "@/components/use-start-chat";
import { api, ApiError } from "@/lib/client";
import { getCountry, languageName } from "@/lib/geo";
import { compact, hueOf, tonalCover } from "@/lib/format";
import { GOALS, PRIVACY_OPTIONS } from "@/lib/constants";
import { ClubCard, EventCard } from "@/components/groups";
import type { ClubSummary, EventItem, Post, Profile, UserMini } from "@/lib/types";

type PostsPage = { items: Post[]; nextOffset: number | null; restricted?: boolean };

export function ProfileView({ nickname }: { nickname: string }) {
  const { data, error, isLoading, mutate } = useSWR<{ profile: Profile }>(`/api/users/${encodeURIComponent(nickname)}`);
  if (isLoading) {
    return (
      <>
        <PageHeader title={nickname} back />
        <PageBody>
          <div role="status" aria-label="Loading profile" className="surface overflow-hidden rounded-[var(--radius-panel)]">
            <Skeleton className="h-36 rounded-none sm:h-48" />
            <div className="px-5 pb-5 sm:px-6">
              <Skeleton className="-mt-12 size-[104px] rounded-full ring-4 ring-surface sm:-mt-14" />
              <Skeleton className="mt-4 h-7 w-48" />
              <Skeleton className="mt-2 h-4 w-64" />
              <Skeleton className="mt-5 h-16 w-full rounded-[14px]" />
            </div>
          </div>
        </PageBody>
      </>
    );
  }
  if (error || !data) {
    return (
      <>
        <PageHeader title={nickname} back />
        <PageBody>
          {error instanceof ApiError && error.status === 404 ? (
            <Empty icon={<UserRoundX />} title="Profile not available" text="This member doesn't exist, deleted their account, or you can't see them." action={<ButtonLink href="/home" variant="soft">Back to feed</ButtonLink>} />
          ) : (
            <ErrorState error={error} retry={() => mutate()} />
          )}
        </PageBody>
      </>
    );
  }
  return <ProfileBody key={data.profile.id} profile={data.profile} reload={() => mutate()} />;
}

function ProfileBody({ profile: p, reload }: { profile: Profile; reload: () => void }) {
  const toast = useToast();
  const rel = p.relation;
  const [tab, setTab] = useState<"posts" | "teams" | "clubs" | "events" | "saved">("posts");
  const [list, setList] = useState<null | "friends" | "followers" | "following">(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [confirm, setConfirm] = useState<null | "block" | "unfriend">(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { start, busy: chatBusy } = useStartChat();
  const country = getCountry(p.countryCode);
  const hue = hueOf(p.nickname);

  const run = async (key: string, fn: () => Promise<unknown>, msg?: string) => {
    setBusy(key);
    try {
      await fn();
      if (msg) toast.success(msg);
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    const url = `${window.location.origin}/u/${p.nickname}`;
    try {
      if (navigator.share) await navigator.share({ title: p.nickname, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success("Profile link copied");
      }
    } catch {
      /* dismissed */
    }
  };

  const friendButton = () => {
    if (rel.isFriend) {
      return <Button variant="secondary" onClick={() => setConfirm("unfriend")}><Check className="size-4" /> Friends</Button>;
    }
    if (rel.request?.direction === "incoming") {
      return (
        <>
          <Button loading={busy === "accept"} onClick={() => run("accept", () => api(`/api/friends/requests/${rel.request!.id}`, { method: "PATCH", body: { action: "accept" } }), "You're now friends")}><Check className="size-4" /> Accept request</Button>
          <Button variant="secondary" loading={busy === "decline"} onClick={() => run("decline", () => api(`/api/friends/requests/${rel.request!.id}`, { method: "PATCH", body: { action: "decline" } }))}><X className="size-4" /></Button>
        </>
      );
    }
    if (rel.request?.direction === "outgoing") {
      return <Button variant="secondary" loading={busy === "cancel"} onClick={() => run("cancel", () => api(`/api/friends/requests/${rel.request!.id}`, { method: "PATCH", body: { action: "cancel" } }), "Request cancelled")}>Requested</Button>;
    }
    if (rel.canRequest) {
      return <Button loading={busy === "add"} onClick={() => run("add", () => api("/api/friends/requests", { body: { targetId: p.id, source: "profile" } }), "Friend request sent")}><UserPlus className="size-4" /> Add friend</Button>;
    }
    return null;
  };

  return (
    <>
      <PageHeader title={p.nickname} subtitle={`${compact(p.counts.posts)} posts`} back={!rel.isMe} bell={rel.isMe} actions={rel.isMe ? <ButtonLink href="/settings" variant="ghost" size="icon" aria-label="Settings"><Settings className="size-5" /></ButtonLink> : undefined} />
      <PageBody>
        <Card className="overflow-hidden rounded-[var(--radius-panel)]">
          <div
            className="relative h-36 sm:h-48"
            style={{
              background: p.coverUrl
                ? undefined
                : p.accent
                  ? `radial-gradient(120% 140% at 85% 0%, color-mix(in srgb, ${p.accent} 70%, transparent), transparent 60%), linear-gradient(160deg, color-mix(in srgb, ${p.accent} 45%, #0b0d12), #0b0d12)`
                  : tonalCover(hue),
            }}
          >
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[color-mix(in_srgb,var(--surface)_55%,transparent)] to-transparent" />
            {p.coverUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.coverUrl} alt="" className="size-full object-cover" />
            )}
          </div>
          <div className="px-5 pb-5 sm:px-6">
            <div className="-mt-12 flex flex-wrap items-end gap-3 sm:-mt-14">
              <span className="relative">
                <Avatar src={p.avatarUrl} name={p.nickname} size={104} className="ring-4 ring-surface" />
                {p.online && <span className="absolute right-2 bottom-2 size-4 rounded-full border-[3px] border-surface bg-success" title="Online" />}
              </span>
              <div className="ml-auto flex flex-wrap items-center gap-2 pt-14">
                {rel.isMe ? (
                  <>
                    <ButtonLink href="/profile/edit" variant="secondary"><Pencil className="size-4" /> Edit profile</ButtonLink>
                    <Button variant="secondary" size="icon" aria-label="Share profile" onClick={share}><Share2 className="size-4" /></Button>
                  </>
                ) : rel.blockedByMe ? (
                  <Button variant="secondary" loading={busy === "unblock"} onClick={() => run("unblock", () => api(`/api/members/${p.id}/block`, { method: "DELETE" }), "Unblocked")}>Unblock</Button>
                ) : (
                  <>
                    {friendButton()}
                    {rel.canMessage && <Button variant="secondary" loading={chatBusy === p.id} onClick={() => start(p.id)}><MessageCircle className="size-4" /> Message</Button>}
                    {rel.sameAgeGroup && (
                      <Button variant={rel.following ? "secondary" : "outline"} loading={busy === "follow"} onClick={() => run("follow", () => api(`/api/members/${p.id}/follow`, { method: rel.following ? "DELETE" : "POST" }))}>
                        {rel.following ? "Following" : "Follow"}
                      </Button>
                    )}
                    <Menu
                      trigger={(t) => <Button {...t} variant="secondary" size="icon" aria-label="More"><MoreHorizontal className="size-5" /></Button>}
                      items={[
                        { label: "Share profile", icon: <Share2 />, onSelect: share },
                        { label: "Remove friend", icon: <UserMinus />, onSelect: () => setConfirm("unfriend"), hidden: !rel.isFriend },
                        { label: "Report", icon: <Flag />, onSelect: () => setReport({ type: "user", id: p.id, label: p.nickname }), danger: true },
                        { label: "Block", icon: <ShieldBan />, onSelect: () => setConfirm("block"), danger: true },
                      ]}
                    />
                  </>
                )}
              </div>
            </div>
            <div className="mt-3">
              <h1 className="flex flex-wrap items-center gap-2 font-display text-title-1 font-semibold">
                {p.displayName || p.nickname}
                <PlanBadge plan={p.plan} />
                <StaffBadge role={p.role} />
                {p.role !== "user" && <Badge tone="accent">{p.role === "admin" ? "TOGETHER team" : "Moderator"}</Badge>}
              </h1>
              {p.displayName && <p className="text-body font-medium text-fg-2">@{p.nickname}</p>}
              <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-callout text-fg-2">
                {p.age !== null && <span>{p.age} years</span>}
                {(p.city || country) && <span className="inline-flex items-center gap-1"><MapPin className="size-4" />{[p.city, country ? `${country.flag} ${country.name}` : null].filter(Boolean).join(", ")}</span>}
                <span className="inline-flex items-center gap-1"><CalendarDays className="size-4" />Joined {new Date(p.joinedAt).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</span>
              </p>
            </div>
            {p.restricted ? (
              <div className="mt-5 flex items-center gap-3 rounded-[14px] border border-line bg-surface-2/50 p-4 text-callout text-fg-2"><Lock className="size-5 shrink-0" /> This profile is private. {rel.canRequest ? "Add them as a friend to see more." : ""}</div>
            ) : (
              <>
                {p.bio && <p className="mt-4 text-body leading-relaxed break-words whitespace-pre-wrap">{p.bio}</p>}
                {p.interests.length > 0 && <div className="mt-4 flex flex-wrap gap-1.5">{p.interests.map((i) => <InterestPill key={i.id} interest={i} size="sm" />)}</div>}
                <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-caption text-fg-2">
                  {p.languages.length > 0 && <span className="inline-flex items-center gap-1.5"><Languages className="size-4" />{p.languages.map(languageName).join(", ")}</span>}
                  {p.goals.length > 0 && <span className="inline-flex items-center gap-1.5"><Globe2 className="size-4" />{p.goals.map((g) => GOALS.find((x) => x.id === g)?.label).filter(Boolean).join(" · ")}</span>}
                </div>
              </>
            )}
            <div className="mt-5 grid grid-cols-4 divide-x divide-line overflow-hidden rounded-[14px] border border-line bg-[color-mix(in_srgb,var(--surface-2)_35%,transparent)]">
              <Stat label="Posts" n={p.counts.posts} />
              <Stat label="Friends" n={p.counts.friends} onClick={p.restricted ? undefined : () => setList("friends")} />
              <Stat label="Followers" n={p.counts.followers} onClick={p.restricted ? undefined : () => setList("followers")} />
              <Stat label="Following" n={p.counts.following} onClick={p.restricted ? undefined : () => setList("following")} />
            </div>
            {!rel.isMe && !rel.sameAgeGroup && (
              <p className="mt-4 flex items-center gap-2 text-caption text-fg-3"><ShieldCheck className="size-4" /> Contact between teens and adults is limited for everyone&apos;s safety.</p>
            )}
          </div>
        </Card>

        {!p.restricted && (
          <div className="mt-6">
            <Tabs
              value={tab}
              onChange={setTab}
              className="mb-4"
              items={[
                { value: "posts", label: <><LayoutGrid className="size-4" /> Posts</> },
                { value: "teams", label: <><Trophy className="size-4" /> Teams</> },
                ...(p.sections.clubs ? [{ value: "clubs" as const, label: <><ShieldCheck className="size-4" /> Clubs</> }] : []),
                ...(p.sections.events ? [{ value: "events" as const, label: <><CalendarDays className="size-4" /> Events</> }] : []),
                ...(rel.isMe ? [{ value: "saved" as const, label: <><Bookmark className="size-4" /> Saved</> }] : []),
              ]}
            />
            {tab === "clubs" ? (
              <ProfileClubs nickname={p.nickname} isMe={rel.isMe} />
            ) : tab === "events" ? (
              <ProfileEvents nickname={p.nickname} isMe={rel.isMe} />
            ) : (
              <PostList key={tab} nickname={p.nickname} tab={tab} pinnedId={p.pinnedPostId} isMe={rel.isMe} />
            )}
          </div>
        )}
      </PageBody>

      <PeopleModal nickname={p.nickname} kind={list} onClose={() => setList(null)} />
      <ReportDialog target={report} onClose={() => setReport(null)} />
      <Confirm
        open={confirm === "block"}
        onClose={() => setConfirm(null)}
        title={`Block ${p.nickname}?`}
        text="They can't see your profile, message you or find you, and you'll stop being friends. They aren't told. You can unblock them anytime."
        confirmLabel="Block"
        danger
        loading={busy === "block"}
        onConfirm={() => run("block", () => api(`/api/members/${p.id}/block`, { method: "POST" }), `${p.nickname} is blocked`).then(() => setConfirm(null))}
      />
      <Confirm
        open={confirm === "unfriend"}
        onClose={() => setConfirm(null)}
        title={`Remove ${p.nickname} as a friend?`}
        confirmLabel="Remove"
        danger
        loading={busy === "unfriend"}
        onConfirm={() => run("unfriend", () => api(`/api/friends/${p.id}`, { method: "DELETE" }), "Friend removed").then(() => setConfirm(null))}
      />
    </>
  );
}

function Stat({ label, n, onClick }: { label: string; n: number; onClick?: () => void }) {
  const inner = (
    <>
      <span className="tabular block text-title-3 font-semibold">{compact(n)}</span>
      <span className="block text-micro text-fg-3">{label}</span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="py-3 text-center transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] focus-visible:-outline-offset-2">{inner}</button>
  ) : (
    <div className="py-3 text-center">{inner}</div>
  );
}

/** On your own profile: who else can see this section, with a way to change it. */
function SectionAudience({ field }: { field: "clubs_visibility" | "events_visibility" }) {
  const { data } = useSWR<{ settings: Record<string, string> }>("/api/settings/privacy");
  const v = data?.settings?.[field] as keyof (typeof PRIVACY_OPTIONS)["clubs_visibility"] | undefined;
  if (!v) return null;
  return (
    <p className="mb-3 flex items-center gap-1.5 px-1 text-caption text-fg-3">
      <Lock className="size-3.5" /> Visible to: {PRIVACY_OPTIONS[field][v]} ·
      <Link href="/settings" className="font-semibold text-accent hover:underline">Change</Link>
    </p>
  );
}

function ProfileClubs({ nickname, isMe }: { nickname: string; isMe: boolean }) {
  const { data, error, isLoading, mutate } = useSWR<{ items: { club: ClubSummary; role: string }[]; hidden: boolean }>(`/api/users/${encodeURIComponent(nickname)}/clubs`);
  return (
    <>
      {isMe && <SectionAudience field="clubs_visibility" />}
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-56 rounded-card" />)}</div>
      ) : error ? (
        <ErrorState error={error} retry={() => mutate()} />
      ) : !data?.items.length ? (
        <Empty
          icon={<ShieldCheck />}
          title="No clubs yet"
          text={isMe ? "Verified clubs you join show up here." : undefined}
          action={isMe ? <ButtonLink href="/clubs" variant="soft">Discover clubs</ButtonLink> : undefined}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {data.items.map(({ club, role }) => (
            <div key={club.id} className="relative">
              {role !== "member" && <Badge tone="accent" className="absolute top-3 left-3 z-10">{role === "owner" ? "Owner" : "Manager"}</Badge>}
              <ClubCard club={club} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function ProfileEvents({ nickname, isMe }: { nickname: string; isMe: boolean }) {
  const { data, error, isLoading, mutate } = useSWR<{ items: EventItem[]; hidden: boolean }>(`/api/users/${encodeURIComponent(nickname)}/events`);
  return (
    <>
      {isMe && <SectionAudience field="events_visibility" />}
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-56 rounded-card" />)}</div>
      ) : error ? (
        <ErrorState error={error} retry={() => mutate()} />
      ) : !data?.items.length ? (
        <Empty
          icon={<CalendarDays />}
          title="No upcoming events"
          text={isMe ? "Events you register for show up here." : undefined}
          action={isMe ? <ButtonLink href="/events" variant="soft">Find events</ButtonLink> : undefined}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">{data.items.map((e) => <EventCard key={e.id} event={e} />)}</div>
      )}
    </>
  );
}

function PostList({ nickname, tab, pinnedId, isMe }: { nickname: string; tab: "posts" | "teams" | "saved"; pinnedId: string | null; isMe: boolean }) {
  const base = `/api/users/${encodeURIComponent(nickname)}/posts?tab=${tab}`;
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<PostsPage>((i, prev) => (prev && prev.nextOffset === null ? null : `${base}&offset=${i === 0 ? 0 : prev!.nextOffset}`));
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const items = (data?.flatMap((d) => d.items) ?? []).filter((x) => !gone.has(x.id));
  const hasMore = !!data && data[data.length - 1]?.nextOffset !== null;
  if (isLoading) return <div className="space-y-4">{[0, 1].map((i) => <Skeleton key={i} className="h-56 rounded-card" />)}</div>;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!items.length) {
    return (
      <Empty
        icon={tab === "saved" ? <Bookmark /> : tab === "teams" ? <Users /> : <LayoutGrid />}
        title={tab === "saved" ? "No saved posts" : tab === "teams" ? "No team posts" : "No posts yet"}
        text={tab === "saved" ? "Tap the bookmark on any post to keep it here. Only you can see your saved posts." : isMe ? "Share something, or look for teammates." : undefined}
        action={isMe && tab !== "saved" ? <ButtonLink href={tab === "teams" ? "/create?type=teammates" : "/create"}>Create a post</ButtonLink> : undefined}
      />
    );
  }
  return (
    <div className="space-y-4">
      {items.map((post) => (
        <div key={post.id}>
          {post.id === pinnedId && tab === "posts" && <p className="mb-1.5 flex items-center gap-1.5 pl-1 text-micro font-semibold text-fg-3"><Pin className="size-3.5" /> Pinned</p>}
          <PostCard post={post} onGone={(id) => setGone((g) => new Set(g).add(id))} />
        </div>
      ))}
      {hasMore && <div className="flex justify-center"><Button variant="secondary" onClick={() => setSize(size + 1)}>Load more</Button></div>}
    </div>
  );
}

function PeopleModal({ nickname, kind, onClose }: { nickname: string; kind: null | "friends" | "followers" | "following"; onClose: () => void }) {
  const url = kind === "friends" ? `/api/users/${encodeURIComponent(nickname)}/friends` : kind ? `/api/users/${encodeURIComponent(nickname)}/follows?type=${kind}` : null;
  const { data, isLoading } = useSWR<{ items: UserMini[]; restricted?: boolean }>(url);
  const title = kind === "friends" ? "Friends" : kind === "followers" ? "Followers" : "Following";
  return (
    <Modal open={!!kind} onClose={onClose} title={title} size="sm">
      {isLoading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
      ) : !data?.items.length ? (
        <p className="py-8 text-center text-callout text-fg-2">{data?.restricted ? "This list is private." : "Nobody here yet."}</p>
      ) : (
        <ul className="space-y-1">
          {data.items.map((u) => (
            <li key={u.id}>
              <Link href={`/u/${u.nickname}`} onClick={onClose} className="flex items-center gap-3 rounded-[12px] px-1.5 py-1.5 transition-colors hover:bg-surface-2">
                <Avatar src={u.avatarUrl} name={u.nickname} size={40} />
                <span className="flex items-center gap-1.5 font-semibold">{u.nickname}<PlanBadge plan={u.plan} /></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
