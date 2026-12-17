"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { BadgeCheck, BellRing, Bookmark, CalendarDays, CalendarPlus, CalendarX2, Clock, ExternalLink, Flag, Hash, Link2, Lock, MapPin, MoreHorizontal, Pencil, Share2, ShieldCheck, Users, Video } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Avatar, Badge, Button, ButtonLink, Card, Empty, ErrorState, Input, Notice, PlanBadge, SectionTitle, Skeleton, Textarea } from "@/components/ui/core";
import { Confirm, Menu, Modal } from "@/components/ui/overlay";
import { ImageDrop } from "@/components/pickers";
import { ReportDialog, type ReportTarget } from "@/components/report";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { hueOf, tonalCover, toLocalInput } from "@/lib/format";
import { AGE_POLICIES, VENUE_KINDS, type VenueKind } from "@/lib/constants";
import { cn } from "@/lib/cn";
import type { EventItem } from "@/lib/types";
import type { Plan } from "@/lib/constants";
import { InviteButton } from "@/components/invite";

export function EventView({ id }: { id: string }) {
  const { data, error, isLoading, mutate } = useSWR<{ event: EventItem }>(`/api/events/${id}`);
  if (isLoading) return <><PageHeader title="Event" back /><PageBody><Skeleton className="h-72 rounded-card" /></PageBody></>;
  if (error || !data) {
    return (
      <>
        <PageHeader title="Event" back />
        <PageBody>
          {error instanceof ApiError && error.status === 404 ? <Empty icon={<CalendarX2 />} title="Event not available" text="It may have been removed, or it's for a different age group." action={<ButtonLink href="/events" variant="soft">All events</ButtonLink>} /> : <ErrorState error={error} retry={() => mutate()} />}
        </PageBody>
      </>
    );
  }
  return <EventBody e={data.event} set={(ev) => mutate({ event: ev }, { revalidate: false })} reload={() => mutate()} />;
}

function EventBody({ e, set, reload }: { e: EventItem; set: (e: EventItem) => void; reload: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [edit, setEdit] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState("");
  const [unregister, setUnregister] = useState(false);
  const start = new Date(e.startsAt);
  const end = e.endsAt ? new Date(e.endsAt) : null;
  const left = e.maxParticipants !== null ? Math.max(0, e.maxParticipants - e.participantCount) : null;
  const hue = hueOf(e.title);

  const register = async () => {
    setBusy(true);
    try {
      const r = await api<{ event: EventItem }>(`/api/events/${e.id}/register`, { method: "POST" });
      set(r.event);
      toast.success("You're registered. See you there!");
    } catch (err) {
      toast.error(err);
      reload();
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const next = !e.viewer.saved;
    set({ ...e, viewer: { ...e.viewer, saved: next } });
    try {
      await api(`/api/events/${e.id}/save`, { method: next ? "POST" : "DELETE" });
    } catch (err) {
      set(e);
      toast.error(err);
    }
  };
  const link = () => `${location.origin}/events/${e.id}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link());
      toast.success("Link copied");
    } catch {
      toast.error(new Error("Couldn't copy the link. Copy it from the address bar instead."));
    }
  };
  // The system share sheet (phones, and desktop browsers that have one).
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const share = async () => {
    try {
      await navigator.share({ title: e.title, url: link() });
    } catch {
      /* dismissed */
    }
  };

  return (
    <>
      <PageHeader
        kind="Event"
        back
        actions={
          <>
            {e.viewer.upcoming && <InviteButton type="event" id={e.id} variant="ghost" compact />}
            <Button variant="ghost" size="icon" aria-label={e.viewer.saved ? "Remove from saved" : "Save"} onClick={save}>
              <Bookmark className={cn("size-5", e.viewer.saved && "fill-current text-accent")} />
            </Button>
            <Menu
              trigger={(p) => <Button {...p} variant="ghost" size="icon" aria-label="More"><MoreHorizontal className="size-5" /></Button>}
              items={[
                { label: "Share…", icon: <Share2 />, onSelect: share, hidden: !canShare },
                { label: "Copy link", icon: <Link2 />, onSelect: copy },
                { label: "Edit event", icon: <Pencil />, onSelect: () => setEdit(true), hidden: !e.viewer.canManage || e.status !== "scheduled" },
                { label: "Cancel event", icon: <CalendarX2 />, onSelect: () => setCancel(true), danger: true, hidden: !e.viewer.canManage || e.status !== "scheduled" },
                { label: "Report event", icon: <Flag />, onSelect: () => setReport({ type: "event", id: e.id, label: e.title }), danger: true, hidden: e.viewer.canManage },
              ]}
            />
          </>
        }
      />
      <PageBody className="pb-32 lg:pb-6">
        <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-5">
            <Card className="overflow-hidden">
              <div className={cn("relative aspect-[2/1] overflow-hidden rounded-card", e.status === "cancelled" && "opacity-50 grayscale")} style={e.coverUrl ? undefined : { background: tonalCover(hue) }}>
                {e.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={e.coverUrl} alt="" className="size-full object-cover" />
                ) : (
                  <CalendarDays className="absolute top-1/2 left-1/2 size-16 -translate-1/2 text-white/50" />
                )}
                              </div>
              <div className="pt-5">
                <p className="text-callout font-semibold text-accent">{start.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
                <h1 className="mt-1 font-display text-title-1 leading-tight font-bold text-balance">{e.title}</h1>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {e.status === "cancelled" && <Badge tone="danger">Cancelled</Badge>}
                  {e.category && <Badge>{e.category.name}</Badge>}
                  {e.agePolicy !== "all_ages" && <Badge tone="warning">{AGE_POLICIES[e.agePolicy].label}</Badge>}
                  {e.requiresVerification && <Badge tone="accent">Verified participants only</Badge>}
                  {e.viewer.registered && <Badge tone="success">You&apos;re going</Badge>}
                </div>
                {e.description && <p className="mt-4 text-body leading-relaxed break-words whitespace-pre-wrap">{e.description}</p>}
              </div>
            </Card>
            {e.rules && (
              <Card>
                <SectionTitle>Rules and what to bring</SectionTitle>
                <p className="text-body break-words whitespace-pre-wrap text-fg-2">{e.rules}</p>
              </Card>
            )}
            {e.viewer.canManage && <Participants id={e.id} />}
          </div>

          <div className="space-y-4">
            <Card className="space-y-4 text-callout">
              <Row icon={<Clock />} title={start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + (end ? ` – ${end.toLocaleString("en-GB", end.toDateString() === start.toDateString() ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "")} text={start.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} />
              {e.online ? (
                <Row
                  icon={<Video />}
                  title="Online"
                  text={
                    <>
                      {e.onlineUrl && e.viewer.upcoming ? (
                        <a href={e.onlineUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1 font-semibold text-accent hover:underline">
                          <span className="truncate">{e.onlineUrl.replace(/^https:\/\//, "")}</span>
                          <ExternalLink className="size-3.5 shrink-0" />
                        </a>
                      ) : e.onlineUrl ? (
                        <span className="text-fg-3">The event has ended.</span>
                      ) : null}
                      <span className="mt-1 flex items-center gap-1 text-micro text-fg-3"><Lock className="size-3.5" />{e.addressNote}</span>
                    </>
                  }
                />
              ) : (
              <Row
                icon={<MapPin />}
                title={e.venueName}
                text={
                  <>
                    {e.address ? <a href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(e.address)}`} target="_blank" rel="noreferrer" className="text-accent hover:underline">{e.address}</a> : e.city}
                    {e.venueKind && <span className="block text-caption text-fg-3">{VENUE_KINDS[e.venueKind as VenueKind] ?? "Public place"}</span>}
                    {e.hybrid && e.onlineUrl && e.viewer.upcoming && (
                      <a href={e.onlineUrl} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-flex max-w-full items-center gap-1 font-semibold text-accent hover:underline">
                        <Video className="size-3.5 shrink-0" /><span className="truncate">{e.onlineUrl.replace(/^https:\/\//, "")}</span>
                      </a>
                    )}
                    {e.hybrid && !e.onlineUrl && <span className="mt-1 block text-caption text-fg-3">Also online: the link is shown once you register.</span>}
                    <span className="mt-1 flex items-center gap-1 text-micro text-fg-3"><ShieldCheck className="size-3.5" />{e.addressNote}</span>
                  </>
                }
              />
              )}
              <Row icon={<Users />} title={`${e.participantCount} going`} text={left !== null ? (left > 0 ? `${left} of ${e.maxParticipants} spots left` : "Full") : "No limit"} />
              {e.club && (
                <Link href={`/clubs/${e.club.slug}`} className="row-hover flex items-center gap-3 border-t border-line pt-4">
                  <Avatar src={e.club.logoUrl} name={e.club.name} size={36} className="rounded-xl" />
                  <span className="min-w-0 flex-1"><span className="block text-micro text-fg-3">Organised by</span><span className="flex items-center gap-1 truncate font-semibold">{e.club.name}<BadgeCheck className="size-4 text-accent" /></span></span>
                </Link>
              )}
              {e.community && (
                <Link href={`/communities/${e.community.slug}`} className="row-hover flex items-center gap-3 border-t border-line pt-4">
                  <span className="flex size-9 items-center justify-center text-accent"><Hash className="size-5" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-micro text-fg-3">Organised by the community</span><span className="block truncate font-semibold">{e.community.name}</span></span>
                </Link>
              )}
            </Card>
            <div className="fixed inset-x-0 bottom-[var(--dock)] z-30 border-t border-line bg-bg p-3 lg:static lg:border-0 lg:p-0">
              {e.viewer.registered ? (
                <Button variant="secondary" size="lg" block onClick={() => setUnregister(true)} disabled={e.status !== "scheduled"}>Cancel my registration</Button>
              ) : e.viewer.canRegister ? (
                <Button variant="accent" size="lg" block loading={busy} onClick={register}>Register · free</Button>
              ) : (
                <Button size="lg" block disabled>{e.viewer.reason ?? "Registration closed"}</Button>
              )}
            </div>
            {e.viewer.upcoming && (
              <div className="space-y-2">
                {e.viewer.registered && (
                  <p className="flex items-start gap-2 px-1 text-caption text-fg-2">
                    <BellRing className="mt-0.5 size-4 shrink-0 text-accent" />
                    <span>We&apos;ll remind you about a day and an hour before it starts. You can switch reminders off in <Link href="/settings" className="font-semibold text-accent hover:underline">Settings → Notifications</Link>.</span>
                  </p>
                )}
                <a
                  href={`/api/events/${e.id}/calendar`}
                  download
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-control bg-surface-2 text-callout font-semibold transition hover:bg-surface-3"
                >
                  <CalendarPlus className="size-[18px]" /> Add to calendar
                </a>
              </div>
            )}
            <p className="px-1 text-micro text-fg-3">Only the organisers see who registered. Meet in public, tell someone where you go, and report anything that feels wrong.</p>
          </div>
        </div>
      </PageBody>

      <ReportDialog target={report} onClose={() => setReport(null)} />
      <Confirm
        open={unregister}
        onClose={() => setUnregister(false)}
        title="Cancel your registration?"
        text="Your spot is released for someone else."
        confirmLabel="Cancel registration"
        danger
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            const r = await api<{ event: EventItem | null }>(`/api/events/${e.id}/register`, { method: "DELETE" });
            if (r.event) set(r.event);
            setUnregister(false);
          } catch (err) {
            toast.error(err);
          } finally {
            setBusy(false);
          }
        }}
      />
      <Confirm
        open={cancel}
        onClose={() => setCancel(false)}
        title="Cancel this event?"
        text={`All ${e.participantCount} registered people are notified. This can't be undone.`}
        confirmLabel="Cancel event"
        danger
        loading={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api(`/api/events/${e.id}`, { method: "PATCH", body: { action: "cancel", reason: reason.trim() || undefined } });
            setCancel(false);
            reload();
          } catch (err) {
            toast.error(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Textarea className="mt-4" label="Reason" optional value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={300} rows={2} />
      </Confirm>
      {edit && <EditEvent e={e} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />}
    </>
  );
}

function Row({ icon, title, text }: { icon: React.ReactNode; title: React.ReactNode; text: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="flex w-7 shrink-0 pt-0.5 text-fg-2 [&_svg]:size-[18px]">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <div className="text-fg-2">{text}</div>
      </div>
    </div>
  );
}

function Participants({ id }: { id: string }) {
  const { data, isLoading, error } = useSWR<{ items: { id: string; nickname: string; avatarUrl: string | null; plan: Plan; registeredAt: string; ageGroup?: string }[]; total: number; hidden: number }>(`/api/events/${id}/participants`);
  return (
    <Card>
      <SectionTitle>Registered · {data?.total ?? "…"}</SectionTitle>
      {isLoading ? <Skeleton className="h-20" /> : error ? <p className="text-callout text-danger">{error.message}</p> : !data?.items.length ? <p className="text-callout text-fg-2">Nobody has registered yet.</p> : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.items.map((p) => (
            <li key={p.id}>
              <Link href={`/u/${p.nickname}`} className="flex items-center gap-2.5 rounded-xl p-1.5 hover:bg-surface-2">
                <Avatar src={p.avatarUrl} name={p.nickname} size={34} />
                <span className="flex min-w-0 flex-1 items-center gap-1 truncate text-callout font-semibold">{p.nickname}<PlanBadge plan={p.plan} /></span>
                {p.ageGroup === "under_18" && <span className="text-[11px] text-fg-3">u18</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!!data?.hidden && <p className="mt-3 text-micro text-fg-3">{data.hidden} participants from another age group are hidden from you.</p>}
    </Card>
  );
}

function EditEvent({ e, onClose, onSaved }: { e: EventItem; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    title: e.title,
    description: e.description,
    startsAt: toLocalInput(new Date(e.startsAt)),
    endsAt: e.endsAt ? toLocalInput(new Date(e.endsAt)) : "",
    venueName: e.venueName,
    address: e.address ?? "",
    onlineUrl: e.onlineUrl ?? "",
    maxParticipants: e.maxParticipants?.toString() ?? "",
    rules: e.rules,
  });
  const [cover, setCover] = useState<{ id: string | null; url: string | null } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const body: Record<string, unknown> = { action: "update" };
      if (f.title !== e.title) body.title = f.title;
      if (f.description !== e.description) body.description = f.description;
      if (f.rules !== e.rules) body.rules = f.rules;
      if (new Date(f.startsAt).toISOString() !== e.startsAt) body.startsAt = new Date(f.startsAt).toISOString();
      const endIso = f.endsAt ? new Date(f.endsAt).toISOString() : null;
      if (endIso !== e.endsAt) body.endsAt = endIso;
      if (e.online) {
        if (f.onlineUrl.trim() && f.onlineUrl.trim() !== (e.onlineUrl ?? "")) body.onlineUrl = f.onlineUrl.trim();
      } else {
        if (f.venueName !== e.venueName) body.venueName = f.venueName;
        if (f.address.trim() && f.address.trim() !== (e.address ?? "")) body.address = f.address.trim();
      }
      const max = f.maxParticipants ? Number(f.maxParticipants) : null;
      if (max !== e.maxParticipants) body.maxParticipants = max;
      if (cover) body.coverId = cover.id;
      await api(`/api/events/${e.id}`, { method: "PATCH", body });
      toast.success("Event updated");
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Edit event" size="lg" footer={<div className="flex gap-3"><Button variant="secondary" block onClick={onClose}>Close</Button><Button block loading={busy} onClick={save}>Save changes</Button></div>}>
      <div className="space-y-4">
        <ImageDrop purpose="event_cover" url={cover ? cover.url : e.coverUrl} onUploaded={(m) => setCover({ id: m.id, url: m.url })} onClear={() => setCover({ id: null, url: null })} aspect="aspect-[2/1]" label="Cover image" />
        <Input label="Title" value={f.title} onChange={(ev) => setF({ ...f, title: ev.target.value })} maxLength={120} error={errors.title} />
        <Textarea label="Description" value={f.description} onChange={(ev) => setF({ ...f, description: ev.target.value })} maxLength={3000} rows={4} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Starts" type="datetime-local" value={f.startsAt} onChange={(ev) => setF({ ...f, startsAt: ev.target.value })} error={errors.startsAt} />
          <Input label="Ends" optional type="datetime-local" value={f.endsAt} onChange={(ev) => setF({ ...f, endsAt: ev.target.value })} error={errors.endsAt} />
        </div>
        {e.online || e.hybrid ? (
          <>
            <Input label="Link to join" type="url" inputMode="url" value={f.onlineUrl} onChange={(ev) => setF({ ...f, onlineUrl: ev.target.value })} maxLength={500} error={errors.onlineUrl} hint="Only registered participants see it." />
            {f.onlineUrl.trim() !== (e.onlineUrl ?? "") && f.onlineUrl.trim() && <Notice tone="warning">Participants are notified about the new link.</Notice>}
          </>
        ) : (
          <>
            <Input label={e.club ? "Venue name" : "Public meeting point"} value={f.venueName} onChange={(ev) => setF({ ...f, venueName: ev.target.value })} error={errors.venueName} />
            <Input label="Address" optional={!e.club} value={f.address} onChange={(ev) => setF({ ...f, address: ev.target.value })} error={errors.address} hint="A new address is reviewed by our team. Only registered participants see it." />
            {(f.venueName !== e.venueName || (f.address.trim() !== (e.address ?? "") && f.address.trim())) && <Notice tone="warning">Participants are notified, and a changed venue is checked by our team before the address is shown.</Notice>}
          </>
        )}
        <Input label="Maximum participants" optional type="number" min={1} value={f.maxParticipants} onChange={(ev) => setF({ ...f, maxParticipants: ev.target.value })} error={errors.maxParticipants} />
        <Textarea label="Rules and what to bring" value={f.rules} onChange={(ev) => setF({ ...f, rules: ev.target.value })} maxLength={2000} rows={3} />
      </div>
    </Modal>
  );
}
