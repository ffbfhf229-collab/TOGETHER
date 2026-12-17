"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { BadgeCheck, Building2, CalendarDays, Camera, ChevronLeft, ChevronRight, Flag, Globe, Hourglass, LogOut, Mail, MapPin, MoreHorizontal, Phone, Settings2, ShieldCheck, ShieldOff, Users, CalendarPlus, Megaphone, X } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Avatar, Badge, Button, ButtonLink, Card, Empty, ErrorState, InterestIcon, Notice, PlanBadge, SectionTitle, Skeleton, Tabs, Textarea } from "@/components/ui/core";
import { Confirm, Menu, Modal } from "@/components/ui/overlay";
import { ClubStatusBadge, EventCard, ScheduleView } from "@/components/groups";
import { PostCard } from "@/components/post/post-card";
import { ReportDialog, type ReportTarget } from "@/components/report";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { compact, hueOf, tonalCover } from "@/lib/format";
import { ORGANIZATION_TYPES } from "@/lib/constants";
import type { ClubDetail, ClubPhoto, EventItem, Post, UserMini } from "@/lib/types";
import { InviteButton } from "@/components/invite";

type Detail = { club: ClubDetail; canManage: boolean; isOwner: boolean; requestCount?: number };

export function ClubView({ slug }: { slug: string }) {
  const { data, error, isLoading, mutate } = useSWR<Detail>(`/api/clubs/${slug}`);
  if (isLoading) return <><PageHeader title="Club" back /><PageBody><Skeleton className="h-56 rounded-card" /></PageBody></>;
  if (error || !data) {
    return (
      <>
        <PageHeader title="Club" back />
        <PageBody>
          {error instanceof ApiError && error.status === 404 ? <Empty icon={<ShieldOff />} title="Club not available" text="This club doesn't exist or isn't public yet." action={<ButtonLink href="/clubs" variant="soft">All clubs</ButtonLink>} /> : <ErrorState error={error} retry={() => mutate()} />}
        </PageBody>
      </>
    );
  }
  return <ClubBody d={data} reload={() => mutate()} />;
}

function ClubBody({ d, reload }: { d: Detail; reload: () => void }) {
  const { club: c, canManage, isOwner } = d;
  const toast = useToast();
  const [tab, setTab] = useState<"about" | "photos" | "posts" | "events" | "members">("about");
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState("");
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [leave, setLeave] = useState(false);
  const [busy, setBusy] = useState(false);
  const hue = hueOf(c.name);
  const open = c.status === "verified" && c.planActive;
  const pending = c.myStatus === "pending";
  const join = async (note = "") => {
    setBusy(true);
    try {
      const r = await api<{ status: "active" | "pending" }>(`/api/clubs/${c.slug}/join`, { body: { message: note } });
      toast.success(r.status === "pending" ? "Request sent. You'll get a notification when the club answers." : `Welcome to ${c.name}`);
      setAsking(false);
      setMessage("");
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        kind="Club"
        back
        actions={canManage ? (
          <ButtonLink href={`/clubs/${c.slug}/manage${d.requestCount ? "#requests" : ""}`} size="sm" variant="secondary">
            <Settings2 className="size-4" /> Manage
            {!!d.requestCount && <span className="rounded-full bg-accent px-1.5 text-[11px] leading-[18px] font-semibold text-on-accent" aria-label={`${d.requestCount} membership requests`}>{d.requestCount}</span>}
          </ButtonLink>
        ) : undefined}
      />
      <PageBody>
        {c.status !== "verified" && (
          <Notice tone={c.status === "rejected" || c.status === "suspended" ? "danger" : "warning"} className="mb-4">
            This club is <strong>{c.status.replace("_", " ")}</strong> and not visible to the public.{canManage && <> <Link href={`/clubs/${c.slug}/manage`} className="font-semibold text-accent">See status</Link></>}
          </Notice>
        )}
        {c.status === "verified" && !c.planActive && canManage && (
          <Notice tone="warning" className="mb-4">The club is verified but hidden until the Club plan is active. <Link href={`/clubs/${c.slug}/manage`} className="font-semibold text-accent">Activate it</Link></Notice>
        )}
        <section className="frame frame-hero overflow-hidden p-2.5 pb-5 sm:pb-6">
          <div className="h-40 overflow-hidden rounded-[20px] sm:h-60" style={c.coverUrl ? undefined : { background: tonalCover(hue) }}>
            {c.coverUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.coverUrl} alt="" className="size-full object-cover" />
            )}
          </div>
          <div>
            <div className="-mt-10 flex px-4 sm:px-6 flex-wrap items-end gap-3">
              <span className="flex size-20 items-center justify-center overflow-hidden rounded-[22px] border-4 border-bg bg-surface-2 text-title-1 font-semibold shadow-[var(--shadow-card)]">
                {c.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.logoUrl} alt="" className="size-full object-cover" />
                ) : c.category ? <InterestIcon name={c.category.icon} className="size-8" /> : c.name[0]}
              </span>
              <div className="-mr-4 ml-auto flex items-center gap-2 pt-13 sm:-mr-6">
                {c.myRole === "member" ? (
                  <Button variant="secondary" onClick={() => setLeave(true)}>Joined</Button>
                ) : pending ? (
                  <Button variant="secondary" onClick={() => setLeave(true)}><Hourglass className="size-4" /> Requested</Button>
                ) : !c.myRole && open ? (
                  c.membershipMode === "approval" ? (
                    <Button variant="accent" onClick={() => setAsking(true)}>Request to join</Button>
                  ) : (
                    <Button variant="accent" loading={busy} onClick={() => join()}>Join club</Button>
                  )
                ) : null}
                {c.myRole && !pending && open && <InviteButton type="club" id={c.id} />}
                <Menu
                  trigger={(p) => <Button {...p} variant="secondary" size="icon" aria-label="More"><MoreHorizontal className="size-5" /></Button>}
                  items={[
                    { label: "Leave club", icon: <LogOut />, onSelect: () => setLeave(true), hidden: c.myRole !== "member" && c.myRole !== "manager" },
                    { label: "Cancel request", icon: <X />, onSelect: () => setLeave(true), hidden: !pending },
                    { label: "Report club", icon: <Flag />, onSelect: () => setReport({ type: "club", id: c.id, label: c.name }), danger: true, hidden: !!c.myRole },
                  ]}
                />
              </div>
            </div>
            <h1 className="mt-3 flex flex-wrap items-center gap-2 font-display text-title-1 font-bold">
              {c.name}
              {c.status === "verified" ? <span title="Verified by TOGETHER" className="text-accent"><BadgeCheck className="size-6" /></span> : <ClubStatusBadge status={c.status} />}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-callout text-fg-2">
              {c.category && <span>{c.category.name}</span>}
              <span className="inline-flex items-center gap-1"><MapPin className="size-4" />{c.city}</span>
              <span className="inline-flex items-center gap-1"><Users className="size-4" />{compact(c.memberCount)} {c.memberCount === 1 ? "member" : "members"}</span>
            </p>
            {c.verifiedAt && <p className="mt-2 text-caption text-fg-3">Verified on {new Date(c.verifiedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} · {ORGANIZATION_TYPES[c.organizationType as keyof typeof ORGANIZATION_TYPES] ?? c.organizationType}</p>}
          </div>
        </section>

        <Tabs value={tab} onChange={setTab} className="mt-6 mb-5" items={[{ value: "about", label: "About" }, { value: "photos", label: "Photos" }, { value: "posts", label: "Posts" }, { value: "events", label: "Events" }, { value: "members", label: "Members" }]} />

        {tab === "about" && (
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Card>
              <SectionTitle>About</SectionTitle>
              <p className="text-body leading-relaxed break-words whitespace-pre-wrap">{c.description}</p>
              {c.activities.length > 0 && (
                <>
                  <SectionTitle className="mt-6">Activities</SectionTitle>
                  <div className="flex flex-wrap gap-2">
                    {c.activities.map((a) => <span key={a} className="rounded-full bg-surface-2 px-3 py-1 text-caption font-medium">{a}</span>)}
                  </div>
                </>
              )}
              <SectionTitle className="mt-6">Regular times</SectionTitle>
              <ScheduleView items={c.schedule} />
            </Card>
            <div className="space-y-4">
              <Card className="space-y-2.5 text-callout">
                <SectionTitle className="mb-1">Membership</SectionTitle>
                <p className="flex items-start gap-2 font-semibold">
                  {c.membershipMode === "approval" ? <><ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" /> The club approves new members</> : <><Users className="mt-0.5 size-4 shrink-0 text-accent" /> Open: anyone can join</>}
                </p>
                <p className="text-fg-2">{compact(c.memberCount)} {c.memberCount === 1 ? "member" : "members"}</p>
                {c.membershipInfo && <p className="break-words whitespace-pre-wrap text-fg-2">{c.membershipInfo}</p>}
              </Card>
              <Card className="space-y-3 text-callout">
                <SectionTitle className="mb-1">Venue</SectionTitle>
                <p className="flex items-start gap-2 font-semibold"><Building2 className="mt-0.5 size-4 shrink-0 text-fg-3" />{c.venueName}</p>
                {c.venueAddress ? (
                  <a href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(c.venueAddress)}`} target="_blank" rel="noreferrer" className="flex items-start gap-2 text-accent hover:underline"><MapPin className="mt-0.5 size-4 shrink-0" />{c.venueAddress}</a>
                ) : (
                  <p className="flex items-start gap-2 text-fg-3"><MapPin className="mt-0.5 size-4 shrink-0" />The address is shown once the club is verified.</p>
                )}
              </Card>
              <Card className="space-y-2.5 text-callout">
                <SectionTitle className="mb-1">Contact</SectionTitle>
                <a href={`mailto:${c.contactEmail}`} className="flex items-center gap-2 text-accent hover:underline"><Mail className="size-4" />{c.contactEmail}</a>
                {c.contactPhone && <a href={`tel:${c.contactPhone}`} className="flex items-center gap-2 hover:underline"><Phone className="size-4 text-fg-3" />{c.contactPhone}</a>}
                {c.website && <a href={c.website} target="_blank" rel="noreferrer nofollow" className="flex items-center gap-2 truncate text-accent hover:underline"><Globe className="size-4 shrink-0" />{c.website.replace(/^https:\/\//, "")}</a>}
                <p className="pt-1 text-caption text-fg-3">{c.organizationName}</p>
              </Card>
              {canManage && (
                <Card className="flex flex-wrap gap-2">
                  <ButtonLink href={`/events/new?club=${c.id}`} size="sm" variant="soft"><CalendarPlus className="size-4" /> New event</ButtonLink>
                  <ButtonLink href={`/create?type=club_announcement&club=${c.id}`} size="sm" variant="soft"><Megaphone className="size-4" /> Announcement</ButtonLink>
                </Card>
              )}
            </div>
          </div>
        )}
        {tab === "photos" && <ClubPhotos slug={c.slug} canManage={canManage} />}
        {tab === "posts" && <ClubPosts slug={c.slug} />}
        {tab === "events" && <ClubEvents clubId={c.id} canManage={canManage} />}
        {tab === "members" && <ClubMembers slug={c.slug} />}
      </PageBody>
      <ReportDialog target={report} onClose={() => setReport(null)} />
      <Modal
        open={asking}
        onClose={() => setAsking(false)}
        title={`Join ${c.name}`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
            <Button loading={busy} onClick={() => join(message)}>Send request</Button>
          </div>
        }
      >
        <p className="text-callout text-fg-2">This club reviews new members. The owner or a manager will look at your request, and you&apos;ll get a notification when they answer.</p>
        {c.membershipInfo && <p className="mt-3 rounded-2xl bg-surface-2 px-4 py-3 text-callout break-words whitespace-pre-wrap">{c.membershipInfo}</p>}
        <Textarea
          className="mt-1"
          label={<span className="mt-3 inline-block">Message to the club</span>}
          optional
          rows={3}
          maxLength={500}
          counter
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Say a little about yourself, for example your experience or which group you'd like to join."
        />
      </Modal>
      <Confirm
        open={leave}
        onClose={() => setLeave(false)}
        title={pending ? "Cancel your request?" : `Leave ${c.name}?`}
        text={pending ? "You can ask to join again later." : isOwner ? "Owners can't leave their club." : "You can join again at any time."}
        confirmLabel={pending ? "Cancel request" : "Leave"}
        danger
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api(`/api/clubs/${c.slug}/join`, { method: "DELETE" });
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

function ClubPhotos({ slug, canManage }: { slug: string; canManage: boolean }) {
  const { data, error, isLoading, mutate } = useSWR<{ items: ClubPhoto[] }>(`/api/clubs/${slug}/photos`);
  const [view, setView] = useState<number | null>(null);
  if (isLoading) return <Skeleton className="h-48 rounded-card" />;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  const items = data?.items ?? [];
  if (!items.length) {
    return (
      <Empty
        icon={<Camera />}
        title="No photos yet"
        text={canManage ? "Show people what your club is like: training, matches, the venue." : "The club hasn't added photos yet."}
        action={canManage ? <ButtonLink href={`/clubs/${slug}/manage#photos`} variant="soft">Add photos</ButtonLink> : undefined}
      />
    );
  }
  const cur = view !== null ? items[view] : null;
  const step = (by: number) => setView((v) => (v === null ? v : (v + by + items.length) % items.length));
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map((p, i) => (
          <button key={p.id} type="button" onClick={() => setView(i)} aria-label={p.caption || `Photo ${i + 1}`} className="group relative aspect-square overflow-hidden rounded-2xl bg-surface-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={p.caption} loading="lazy" className="size-full object-cover transition duration-300 group-hover:scale-105" />
            {p.caption && <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-3 pt-6 pb-2 text-left text-micro font-medium text-white">{p.caption}</span>}
          </button>
        ))}
      </div>
      <Modal open={!!cur} onClose={() => setView(null)} size="xl" title={cur?.caption || "Photo"}>
        {cur && (
          <div
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") step(-1);
              if (e.key === "ArrowRight") step(1);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cur.url} alt={cur.caption} className="max-h-[70dvh] w-full rounded-2xl bg-black object-contain" />
            {items.length > 1 && (
              <div className="mt-3 flex items-center justify-between">
                <Button variant="secondary" size="sm" onClick={() => step(-1)}><ChevronLeft className="size-4" /> Previous</Button>
                <span className="text-caption text-fg-3">{(view ?? 0) + 1} / {items.length}</span>
                <Button variant="secondary" size="sm" onClick={() => step(1)}>Next <ChevronRight className="size-4" /></Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}

function ClubPosts({ slug }: { slug: string }) {
  const { data, error, isLoading, size, setSize, mutate } = useSWRInfinite<{ items: Post[]; nextOffset: number | null }>((i, prev) => (prev && prev.nextOffset === null ? null : `/api/clubs/${slug}/posts?offset=${i === 0 ? 0 : prev!.nextOffset}`));
  const items = data?.flatMap((p) => p.items) ?? [];
  if (isLoading) return <Skeleton className="h-56 rounded-card" />;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!items.length) return <Empty icon={<Megaphone />} title="No announcements yet" />;
  return (
    <div className="post-stack">
      {items.map((p) => <PostCard key={p.id} post={p} />)}
      {data && data[data.length - 1]?.nextOffset !== null && <div className="flex justify-center"><Button variant="secondary" onClick={() => setSize(size + 1)}>Load more</Button></div>}
    </div>
  );
}

function ClubEvents({ clubId, canManage }: { clubId: string; canManage: boolean }) {
  const { data, error, isLoading, mutate } = useSWR<{ items: EventItem[] }>(`/api/events?clubId=${clubId}`);
  if (isLoading) return <Skeleton className="h-32 rounded-card" />;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data?.items.length) return <Empty icon={<CalendarDays />} title="No upcoming events" action={canManage ? <ButtonLink href={`/events/new?club=${clubId}`}>Create an event</ButtonLink> : undefined} />;
  return <div className="grid gap-3 md:grid-cols-2">{data.items.map((e) => <EventCard key={e.id} event={e} />)}</div>;
}

function ClubMembers({ slug }: { slug: string }) {
  const { data, error, isLoading, mutate } = useSWR<{ items: (Omit<UserMini, "role"> & { role: string; joinedAt: string })[] }>(`/api/clubs/${slug}/members`);
  if (isLoading) return <Skeleton className="h-40 rounded-card" />;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data?.items.length) return <Empty icon={<Users />} title="No members yet" />;
  return (
    <Card className="divide-y divide-line">
      {data.items.map((m) => (
        <Link key={m.id} href={`/u/${m.nickname}`} className="row-hover flex items-center gap-3 py-3.5">
          <Avatar src={m.avatarUrl} name={m.nickname} size={40} />
          <span className="flex flex-1 items-center gap-1.5 font-semibold">{m.nickname}<PlanBadge plan={m.plan} /></span>
          {m.role !== "member" && <Badge tone="accent">{m.role === "owner" ? "Owner" : "Manager"}</Badge>}
        </Link>
      ))}
    </Card>
  );
}
