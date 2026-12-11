"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BadgeCheck, CalendarDays, Hash, Lock, MapPin, Plus, Trash2, Users, Clock, Video } from "lucide-react";
import { Badge, InterestIcon, Input, Select, Button } from "./ui/core";
import { cn } from "@/lib/cn";
import { compact, hueOf, tonalCover, tonalTile } from "@/lib/format";
import { AGE_POLICIES, CLUB_STATUS, WEEKDAYS, type ClubStatus } from "@/lib/constants";
import type { ClubSummary, CommunitySummary, EventItem, ScheduleItem } from "@/lib/types";

/** Clubs · Events · Communities switcher (one tab on phones). */
export function ExploreNav() {
  const path = usePathname();
  const items = [
    { href: "/clubs", label: "Clubs", icon: <BadgeCheck /> },
    { href: "/events", label: "Events", icon: <CalendarDays /> },
    { href: "/communities", label: "Communities", icon: <Hash /> },
  ];
  return (
    <nav aria-label="Explore" className="mb-6 flex gap-0.5 rounded-[12px] bg-surface-2 p-0.5 shadow-[inset_0_0_0_1px_var(--line)]">
      {items.map((it) => {
        const active = path === it.href;
        return (
          <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined} className={cn("flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[10px] text-callout font-semibold transition-colors duration-150 max-sm:[&_svg]:hidden [&_svg]:size-4", active ? "bg-surface-3 text-fg shadow-[inset_0_1px_0_var(--highlight)]" : "text-fg-3 hover:text-fg")}>
            {it.icon}
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}

const tones = { neutral: "neutral", info: "accent", success: "success", danger: "danger", warning: "warning" } as const;
export function ClubStatusBadge({ status }: { status: ClubStatus }) {
  const s = CLUB_STATUS[status];
  return <Badge tone={tones[s.tone]}>{status === "verified" && <BadgeCheck className="size-3" />}{s.label}</Badge>;
}

function Cover({ url, seed, className }: { url: string | null; seed: string; className?: string }) {
  const hue = hueOf(seed);
  return (
    <div className={cn("relative overflow-hidden", className)} style={url ? undefined : { background: tonalCover(hue) }}>
      {url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="size-full object-cover" loading="lazy" />
      )}
    </div>
  );
}

export function ClubCard({ club }: { club: ClubSummary }) {
  return (
    <Link href={club.myRole === "owner" || club.myRole === "manager" ? (club.status === "verified" ? `/clubs/${club.slug}` : `/clubs/${club.slug}/manage`) : `/clubs/${club.slug}`} className="group lift surface block overflow-hidden rounded-[var(--radius-card)]">
      <Cover url={club.coverUrl} seed={club.name} className="h-28" />
      <div className="relative px-4 pb-4">
        <div className="-mt-7 mb-2 flex items-end justify-between">
          <span className="flex size-14 items-center justify-center overflow-hidden rounded-[16px] border-4 border-surface bg-surface-2 text-title-3 font-semibold">
            {club.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={club.logoUrl} alt="" className="size-full object-cover" />
            ) : club.category ? <InterestIcon name={club.category.icon} className="size-6" /> : club.name[0]}
          </span>
          {club.status !== "verified" ? <ClubStatusBadge status={club.status} /> : club.myRole ? <Badge tone="accent">{club.myRole === "member" ? "Member" : club.myRole === "owner" ? "Owner" : "Manager"}</Badge> : club.myStatus === "pending" ? <Badge>Requested</Badge> : null}
        </div>
        <h3 className="flex items-center gap-1.5 truncate text-title-3 font-semibold">
          <span className="truncate">{club.name}</span>
          {club.status === "verified" && <BadgeCheck className="size-4 shrink-0 text-accent" aria-label="Verified" />}
        </h3>
        <p className="mt-0.5 flex items-center gap-2 text-caption text-fg-3">
          {club.category && <span>{club.category.name}</span>}
          <span className="inline-flex items-center gap-0.5"><MapPin className="size-3" />{club.city}</span>
          <span className="inline-flex items-center gap-0.5"><Users className="size-3" />{compact(club.memberCount)}</span>
        </p>
        <p className="mt-2 line-clamp-2 text-callout text-fg-2">{club.description}</p>
      </div>
    </Link>
  );
}

export function EventCard({ event }: { event: EventItem }) {
  const d = new Date(event.startsAt);
  const left = event.maxParticipants !== null ? Math.max(0, event.maxParticipants - event.participantCount) : null;
  return (
    <Link href={`/events/${event.id}`} className="group lift surface flex gap-4 rounded-[var(--radius-card)] p-3">
      <div className="relative w-28 shrink-0 overflow-hidden rounded-[14px] sm:w-36">
        <Cover url={event.coverUrl} seed={event.title} className="absolute inset-0" />
        <div className="absolute top-2 left-2 rounded-[10px] bg-surface/95 px-2 py-1 text-center leading-none text-fg shadow-[0_2px_8px_rgba(0,0,0,0.25)]">
          <span className="block text-[11px] font-semibold text-danger uppercase">{d.toLocaleDateString("en-GB", { month: "short" })}</span>
          <span className="block text-lg font-semibold">{d.getDate()}</span>
        </div>
      </div>
      <div className="min-w-0 flex-1 py-1">
        <p className="text-micro font-semibold text-accent">{d.toLocaleString("en-GB", { weekday: "long", hour: "2-digit", minute: "2-digit" })}</p>
        <h3 className="mt-0.5 line-clamp-2 text-title-3 leading-snug font-semibold">{event.title}</h3>
        <p className="mt-1 flex items-center gap-1 truncate text-caption text-fg-3">{event.online ? <><Video className="size-3 shrink-0" />Online</> : <><MapPin className="size-3 shrink-0" />{event.venueName}, {event.city}</>}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {event.status === "cancelled" && <Badge tone="danger">Cancelled</Badge>}
          {event.viewer.registered && <Badge tone="success">You&apos;re going</Badge>}
          {event.club && <Badge><BadgeCheck className="size-3" />{event.club.name}</Badge>}
          {event.community && <Badge><Hash className="size-3" />{event.community.name}</Badge>}
          <span className="text-micro text-fg-3">{event.participantCount} going{left !== null ? ` · ${left} spots left` : ""}</span>
        </div>
      </div>
    </Link>
  );
}

export function CommunityCard({ c }: { c: CommunitySummary }) {
  return (
    <Link href={`/communities/${c.slug}`} className="lift surface flex gap-3.5 rounded-[var(--radius-card)] p-4">
      <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[16px] shadow-[inset_0_0_0_1px_var(--line)]" style={c.avatarUrl ? undefined : tonalTile(hueOf(c.name))}>
        {c.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.avatarUrl} alt="" className="size-full object-cover" />
        ) : c.category ? <InterestIcon name={c.category.icon} className="size-6" /> : <Hash className="size-6" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-title-3 font-semibold">{c.name}</span>
          {c.visibility === "private" && <Lock className="size-3.5 shrink-0 text-fg-3" aria-label="Private" />}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-fg-3">
          <span className="inline-flex items-center gap-0.5"><Users className="size-3" />{compact(c.memberCount)} {c.memberCount === 1 ? "member" : "members"}</span>
          {c.agePolicy !== "all_ages" && <span>{AGE_POLICIES[c.agePolicy].label}</span>}
          {c.myStatus === "active" && <span className="font-semibold text-success">Joined</span>}
          {c.myStatus === "pending" && <span className="font-semibold text-warning">Requested</span>}
        </span>
        {c.description && <span className="mt-1.5 line-clamp-2 block text-callout text-fg-2">{c.description}</span>}
      </span>
    </Link>
  );
}

export function ScheduleView({ items }: { items: ScheduleItem[] }) {
  if (!items.length) return <p className="text-callout text-fg-3">No regular schedule published.</p>;
  return (
    <ul className="space-y-1.5">
      {items.map((s, i) => (
        <li key={i} className="flex items-center gap-3 text-callout">
          <span className="w-24 font-semibold">{WEEKDAYS[s.day as keyof typeof WEEKDAYS] ?? s.day}</span>
          <span className="inline-flex items-center gap-1 text-fg-2"><Clock className="size-3.5" />{s.start}–{s.end}</span>
          {s.label && <span className="truncate text-fg-3">{s.label}</span>}
        </li>
      ))}
    </ul>
  );
}

export function ScheduleEditor({ value, onChange }: { value: ScheduleItem[]; onChange: (v: ScheduleItem[]) => void }) {
  const update = (i: number, patch: Partial<ScheduleItem>) => onChange(value.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  return (
    <div className="space-y-2">
      {value.map((s, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto_auto_auto] items-end gap-2 rounded-[14px] border border-line bg-surface-2/30 p-2.5 sm:grid-cols-[130px_100px_100px_1fr_auto]">
          <Select aria-label="Day" value={s.day} onChange={(e) => update(i, { day: e.target.value })}>
            {Object.entries(WEEKDAYS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Input aria-label="Start" type="time" value={s.start} onChange={(e) => update(i, { start: e.target.value })} />
          <Input aria-label="End" type="time" value={s.end} onChange={(e) => update(i, { end: e.target.value })} />
          <Input aria-label="Label" className="col-span-3 sm:col-span-1" value={s.label} maxLength={60} onChange={(e) => update(i, { label: e.target.value })} placeholder="Training, open session…" />
          <Button variant="ghost" size="icon" aria-label="Remove" className="row-start-1 col-start-4 sm:col-start-auto sm:row-start-auto" onClick={() => onChange(value.filter((_, k) => k !== i))}><Trash2 className="size-4" /></Button>
        </div>
      ))}
      {value.length < 21 && (
        <Button variant="soft" size="sm" onClick={() => onChange([...value, { day: "mon", start: "18:00", end: "20:00", label: "" }])}><Plus className="size-4" /> Add a time</Button>
      )}
    </div>
  );
}
