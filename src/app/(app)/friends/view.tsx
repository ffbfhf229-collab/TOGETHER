"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from "motion/react";
import {
  Check, ChevronRight, EyeOff, Globe2, Languages, LocateFixed, MapPin, MessageCircle, MoreHorizontal, RefreshCw, Search, SlidersHorizontal, UserMinus, UserRoundSearch, Users, X, HeartHandshake, UserRound,
} from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { HeroBand } from "@/components/motion";
import { Avatar, Badge, Button, Card, Empty, ErrorState, Input, InterestPill, Notice, PlanBadge, Select, Skeleton, Switch, Tabs } from "@/components/ui/core";
import { Confirm, Menu, Modal } from "@/components/ui/overlay";
import { CountrySelect, InterestPicker, LanguagePicker } from "@/components/pickers";
import { useBadges, useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { useStartChat } from "@/components/use-start-chat";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { getCountry, languageName } from "@/lib/geo";
import { hueOf, timeAgo, dateOnly, tonalCover } from "@/lib/format";
import type { FriendCard, UserMini } from "@/lib/types";
import { PlanetPanel } from "@/components/planet/panel";

type Tab = "planet" | "discover" | "requests" | "friends";
type Filters = { countryCode?: string; city?: string; distanceKm?: number; languages?: string[]; ageMin?: number; ageMax?: number; gender: "any" | "male" | "female"; interests?: string[] };
type RequestItem = { id: string; createdAt: string; source: string; user: UserMini; bio: string };
type FriendItem = { id: string; nickname: string; avatarUrl: string | null; plan: UserMini["plan"]; city: string | null; since: string; online: boolean };

export function FriendsView({ initialTab }: { initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const { badges } = useBadges();
  return (
    <>
      <PageHeader title="Friends" subtitle="Meet people who share your interests" bell />
      <PageBody width={tab === "planet" ? "xl" : "md"}>
        <HeroBand
          compact
          className="mb-6"
          image="/landing/gaming_squad_pc.webp"
          alt="A group of friends cheering around a gaming PC"
          eyebrow="Friends"
          title="Good friends, real ones."
          accent="Start with what you share."
          text="Suggestions come from shared interests, your city and mutual friends. Invisible mode and your privacy settings decide who can find you."
        />
        <Tabs
          value={tab}
          onChange={setTab}
          className="mb-6"
          items={[
            { value: "planet", label: "Planet" },
            { value: "discover", label: "Browse" },
            { value: "requests", label: "Requests", count: badges.friendRequests },
            { value: "friends", label: "My friends" },
          ]}
        />
        {tab === "planet" && <PlanetPanel />}
        {tab === "discover" && <Discover />}
        {tab === "requests" && <Requests />}
        {tab === "friends" && <FriendList onDiscover={() => setTab("discover")} />}
      </PageBody>
    </>
  );
}

// ─── Discover ────────────────────────────────────────────────────────────
function Discover() {
  const me = useUser();
  const [filters, setFilters] = useState<Filters>({ gender: "any" });
  const [round, setRound] = useState(0);
  const [open, setOpen] = useState(false);
  const { data: privacy, mutate: mutatePrivacy } = useSWR<{ settings: { invisible: boolean } | null }>("/api/settings/privacy");
  const toast = useToast();
  const key = me.needsGuardian ? null : (["friend-search", JSON.stringify(filters), round] as const);
  const { data, error, isLoading, mutate } = useSWR(key, ([, f]) => api<{ items: FriendCard[] }>("/api/friends/search", { body: JSON.parse(f) }), {
    revalidateOnFocus: false,
    revalidateIfStale: false,
    revalidateOnReconnect: false,
  });
  const active = Object.entries(filters).filter(([k, v]) => k !== "gender" ? (Array.isArray(v) ? v.length : v !== undefined && v !== "") : v !== "any").length;
  const invisible = !!privacy?.settings?.invisible;

  if (me.needsGuardian) {
    return <Notice tone="warning">Find Friends unlocks once your parent or guardian has confirmed your account.</Notice>;
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={() => setOpen(true)}>
          <SlidersHorizontal className="size-4" /> Filters {active > 0 && <span className="rounded-full bg-accent px-1.5 text-[11px] leading-[18px] text-white">{active}</span>}
        </Button>
        {active > 0 && <Button variant="ghost" size="sm" onClick={() => setFilters({ gender: "any" })}>Clear</Button>}
        <div className="ml-auto flex items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-2">
          <EyeOff className="size-4 text-fg-3" />
          <span className="text-callout font-medium">Invisible</span>
          <Switch
            checked={invisible}
            onChange={async (v) => {
              await mutatePrivacy({ settings: { ...(privacy?.settings ?? {}), invisible: v } }, { revalidate: false });
              try {
                await api("/api/settings/privacy", { method: "PATCH", body: { invisible: v } });
                toast.info(v ? "You're invisible. Nobody can find you in Find Friends." : "You're visible in Find Friends again.");
              } catch (e) {
                toast.error(e);
                mutatePrivacy();
              }
            }}
          />
        </div>
      </div>
      {invisible && <Notice icon={<EyeOff />}>You&apos;re invisible: others can&apos;t find you here, but you can still browse and send requests.</Notice>}

      {isLoading ? (
        <Card className="mx-auto max-w-md space-y-4 p-6"><Skeleton className="mx-auto size-28 rounded-full" /><Skeleton className="mx-auto h-6 w-40" /><Skeleton className="h-20" /></Card>
      ) : error ? (
        <ErrorState error={error} retry={() => mutate()} />
      ) : data ? (
        <Stack key={`${JSON.stringify(filters)}:${round}`} items={data.items} onReload={() => setRound((r) => r + 1)} onFilters={() => setOpen(true)} />
      ) : null}

      <p className="mx-auto flex max-w-md items-start gap-2 text-center text-caption text-fg-3">
        <HeartHandshake className="mt-0.5 size-4 shrink-0" />
        TOGETHER is for friendship, teams and activities — not dating. {me.isMinor ? "You only see members aged 13–17." : "Members under 18 are never shown to adults."}
      </p>
      <FilterSheet open={open} onClose={() => setOpen(false)} value={filters} onApply={(f) => { setFilters(f); setOpen(false); }} />
    </div>
  );
}

function Stack({ items, onReload, onFilters }: { items: FriendCard[]; onReload: () => void; onFilters: () => void }) {
  const toast = useToast();
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [busy, setBusy] = useState(false);
  const card = items[i];
  const next = (d: 1 | -1) => {
    setDir(d);
    setI((x) => x + 1);
  };
  const skip = async () => {
    if (!card) return;
    next(-1);
    api("/api/friends/skip", { body: { targetId: card.id } }).catch(() => null);
  };
  const accept = async () => {
    if (!card || busy) return;
    setBusy(true);
    try {
      const r = await api<{ status: "requested" | "friends" }>("/api/friends/requests", { body: { targetId: card.id, source: "search" } });
      toast.success(r.status === "friends" ? `You and ${card.nickname} are now friends` : `Request sent to ${card.nickname}`);
      next(1);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  if (!card) {
    return (
      <Empty
        icon={<UserRoundSearch />}
        title={items.length ? "That's everyone for now" : "No one matches yet"}
        text={items.length ? "Search again for new suggestions, or widen your filters." : "Try fewer filters, a larger distance, or come back later as more people join."}
        action={
          <div className="flex gap-2">
            <Button onClick={onReload}><RefreshCw className="size-4" /> Search again</Button>
            <Button variant="secondary" onClick={onFilters}><SlidersHorizontal className="size-4" /> Filters</Button>
          </div>
        }
      />
    );
  }
  return (
    <div className="mx-auto max-w-md">
      <div className="relative">
        <AnimatePresence mode="popLayout" custom={dir}>
          <SwipeCard key={card.id} card={card} dir={dir} onSkip={skip} onAccept={accept} />
        </AnimatePresence>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-3">
        <Button variant="secondary" size="lg" onClick={skip} aria-label="Skip"><X className="size-5" /> Skip</Button>
        <Button variant="outline" size="lg" onClick={() => next(1)} aria-label="Next"><ChevronRight className="size-5" /> Next</Button>
        <Button size="lg" onClick={accept} loading={busy} aria-label="Accept and send a friend request"><Check className="size-5" /> Accept</Button>
      </div>
      <p className="mt-3 text-center text-micro text-fg-3">Accept sends a friend request · Skip hides them for 30 days · Next shows them again later · {i + 1} / {items.length}</p>
    </div>
  );
}

function SwipeCard({ card, dir, onSkip, onAccept }: { card: FriendCard; dir: 1 | -1; onSkip: () => void; onAccept: () => void }) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 220], [-10, 10]);
  const yes = useTransform(x, [20, 120], [0, 1]);
  const no = useTransform(x, [-120, -20], [1, 0]);
  const hue = hueOf(card.nickname);
  const country = getCountry(card.countryCode);
  const shared = new Set(card.sharedInterests);
  const interests = [...card.interests].sort((a, b) => Number(shared.has(b.id)) - Number(shared.has(a.id)));
  return (
    <motion.div
      style={{ x, rotate }}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.7}
      onDragEnd={(_, info: PanInfo) => {
        if (info.offset.x > 120) onAccept();
        else if (info.offset.x < -120) onSkip();
      }}
      initial={{ opacity: 0, scale: 0.96, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, x: dir * 320, rotate: dir * 12, transition: { duration: 0.28 } }}
      className="cursor-grab touch-pan-y overflow-hidden rounded-[28px] border border-line bg-surface shadow-pop active:cursor-grabbing"
    >
      <div className="relative h-28" style={{ background: tonalCover(hue) }}>
        <motion.span style={{ opacity: yes }} className="absolute top-4 left-4 rounded-xl border-2 border-white px-3 py-1 text-sm font-semibold tracking-wide text-white uppercase">Accept</motion.span>
        <motion.span style={{ opacity: no }} className="absolute top-4 right-4 rounded-xl border-2 border-white px-3 py-1 text-sm font-semibold tracking-wide text-white uppercase">Skip</motion.span>
      </div>
      <div className="-mt-14 px-6 pb-6">
        <Avatar src={card.avatarUrl} name={card.nickname} size={112} className="ring-4 ring-surface" />
        <div className="mt-3 flex items-center gap-2">
          <h2 className="text-2xl font-semibold">{card.nickname}</h2>
          {card.age !== null && <span className="text-2xl font-medium text-fg-3">{card.age}</span>}
          <PlanBadge plan={card.plan} />
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-callout text-fg-2">
          {(card.city || country) && <span className="inline-flex items-center gap-1"><MapPin className="size-4" />{[card.city, country ? `${country.flag} ${country.name}` : null].filter(Boolean).join(", ")}</span>}
          {card.distance && <span className="inline-flex items-center gap-1"><LocateFixed className="size-4" />{card.distance}</span>}
        </p>
        {card.bio && <p className="mt-4 text-body leading-relaxed break-words whitespace-pre-wrap">{card.bio}</p>}
        {interests.length > 0 && (
          <div className="mt-4">
            {card.sharedInterests.length > 0 && <p className="mb-2 text-caption font-semibold text-accent">{card.sharedInterests.length} shared {card.sharedInterests.length === 1 ? "interest" : "interests"}</p>}
            <div className="flex flex-wrap gap-1.5">
              {interests.slice(0, 10).map((it) => (
                <span key={it.id} className={cn("rounded-full", shared.has(it.id) && "ring-2 ring-accent/60")}><InterestPill interest={it} size="sm" /></span>
              ))}
            </div>
          </div>
        )}
        {card.languages.length > 0 && (
          <p className="mt-4 flex items-center gap-2 text-caption text-fg-2"><Languages className="size-4" />{card.languages.map(languageName).join(", ")}</p>
        )}
        <Link href={`/u/${card.nickname}`} className="mt-4 inline-flex items-center gap-1 text-callout font-semibold text-accent" onPointerDownCapture={(e) => e.stopPropagation()}>
          View profile <ChevronRight className="size-4" />
        </Link>
      </div>
    </motion.div>
  );
}

function FilterSheet({ open, onClose, value, onApply }: { open: boolean; onClose: () => void; value: Filters; onApply: (f: Filters) => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Filters" size="lg">
      {open && <FilterForm value={value} onApply={onApply} />}
    </Modal>
  );
}

function FilterForm({ value, onApply }: { value: Filters; onApply: (f: Filters) => void }) {
  const me = useUser();
  const toast = useToast();
  const [f, setF] = useState<Filters>(value);
  const [locBusy, setLocBusy] = useState(false);
  const { data: profile, mutate } = useSWR<{ profile: { hasLocation: boolean } }>("/api/profile/me");
  const hasLocation = !!profile?.profile.hasLocation;
  const bounds = me.isMinor ? { min: 13, max: 17 } : { min: 18, max: 99 };
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((x) => ({ ...x, [k]: v }));
  const shareLocation = () => {
    if (!("geolocation" in navigator)) return toast.error("Your browser can't share a location.");
    setLocBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await api("/api/profile/location", { method: "PUT", body: { lat: pos.coords.latitude, lng: pos.coords.longitude } });
          await mutate();
          set("distanceKm", f.distanceKm ?? 50);
        } catch (e) {
          toast.error(e);
        } finally {
          setLocBusy(false);
        }
      },
      () => {
        setLocBusy(false);
        toast.error("Location permission was denied.");
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 3_600_000 },
    );
  };
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <CountrySelect value={f.countryCode ?? ""} onChange={(v) => set("countryCode", v || undefined)} allowEmpty="Any country" />
        <Input label="City" value={f.city ?? ""} onChange={(e) => set("city", e.target.value || undefined)} placeholder="Any city" />
      </div>
      <div className="rounded-2xl border border-line p-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-callout font-semibold">Distance</p>
          <span className="text-callout text-fg-2">{f.distanceKm ? `Within ${f.distanceKm} km` : "Any distance"}</span>
        </div>
        {hasLocation ? (
          <>
            <input
              type="range"
              min={5}
              max={500}
              step={5}
              value={f.distanceKm ?? 500}
              onChange={(e) => set("distanceKm", Number(e.target.value) >= 500 ? undefined : Number(e.target.value))}
              className="mt-3 w-full accent-[var(--accent)]"
              aria-label="Maximum distance"
            />
            <button
              type="button"
              className="mt-2 text-caption font-semibold text-fg-3 hover:text-danger"
              onClick={async () => {
                await api("/api/profile/location", { method: "DELETE" }).catch(() => null);
                await mutate();
                set("distanceKm", undefined);
              }}
            >
              Remove my location
            </button>
          </>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <p className="flex-1 text-caption text-fg-2">Share an approximate location (about 11 km) to search by distance. It&apos;s never shown to anyone.</p>
            <Button size="sm" variant="soft" loading={locBusy} onClick={shareLocation}><LocateFixed className="size-4" /> Use my location</Button>
          </div>
        )}
      </div>
      <div>
        <p className="mb-2 text-callout font-semibold">Age</p>
        <div className="grid grid-cols-2 gap-3">
          <Select value={String(f.ageMin ?? bounds.min)} onChange={(e) => set("ageMin", Number(e.target.value))} aria-label="Minimum age">
            {Array.from({ length: bounds.max - bounds.min + 1 }, (_, k) => bounds.min + k).map((a) => <option key={a} value={a}>From {a}</option>)}
          </Select>
          <Select value={String(f.ageMax ?? bounds.max)} onChange={(e) => set("ageMax", Number(e.target.value))} aria-label="Maximum age">
            {Array.from({ length: bounds.max - bounds.min + 1 }, (_, k) => bounds.min + k).map((a) => <option key={a} value={a}>To {a}{a === 99 ? "+" : ""}</option>)}
          </Select>
        </div>
      </div>
      <Select label="Gender" value={f.gender} onChange={(e) => set("gender", e.target.value as Filters["gender"])}>
        <option value="any">Anyone</option>
        <option value="female">Women</option>
        <option value="male">Men</option>
      </Select>
      <div>
        <p className="mb-2 flex items-center gap-2 text-callout font-semibold"><Globe2 className="size-4" /> Speaks</p>
        <LanguagePicker value={f.languages ?? []} onChange={(v) => set("languages", v.length ? v : undefined)} />
      </div>
      <div>
        <p className="mb-2 text-callout font-semibold">Interests</p>
        <InterestPicker value={f.interests ?? []} onChange={(v) => set("interests", v.length ? v : undefined)} />
      </div>
      <div className="sticky bottom-0 -mx-6 -mb-6 flex gap-3 border-t border-line bg-surface px-6 py-4">
        <Button variant="secondary" size="lg" onClick={() => setF({ gender: "any" })}>Reset</Button>
        <Button size="lg" block onClick={() => onApply({ ...f, ageMin: f.ageMin === bounds.min ? undefined : f.ageMin, ageMax: f.ageMax === bounds.max ? undefined : f.ageMax })}>
          <Search className="size-4" /> Show people
        </Button>
      </div>
    </div>
  );
}

// ─── Requests ────────────────────────────────────────────────────────────
const SOURCES: Record<string, string> = { search: "via Find Friends", profile: "from their profile", post: "from a post", community: "from a community", club: "from a club" };

function Requests() {
  const toast = useToast();
  const { refresh } = useBadges();
  const { mutate: globalMutate } = useSWRConfig();
  const { data, error, isLoading, mutate } = useSWR<{ incoming: RequestItem[]; outgoing: RequestItem[] }>("/api/friends/requests");
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (r: RequestItem, action: "accept" | "decline" | "cancel") => {
    setBusy(r.id);
    try {
      await api(`/api/friends/requests/${r.id}`, { method: "PATCH", body: { action } });
      await mutate((d) => d && { incoming: d.incoming.filter((x) => x.id !== r.id), outgoing: d.outgoing.filter((x) => x.id !== r.id) }, { revalidate: false });
      refresh();
      if (action === "accept") {
        toast.success(`You and ${r.user.nickname} are now friends`);
        globalMutate("/api/friends");
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  if (isLoading) return <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)}</div>;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  const { incoming = [], outgoing = [] } = data ?? {};
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 text-caption font-semibold tracking-wide text-fg-3 uppercase">Received · {incoming.length}</h2>
        {incoming.length === 0 ? (
          <Card className="p-6 text-center text-callout text-fg-2">No new requests.</Card>
        ) : (
          <Card className="divide-y divide-line">
            {incoming.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 p-4">
                <Link href={`/u/${r.user.nickname}`}><Avatar src={r.user.avatarUrl} name={r.user.nickname} size={48} /></Link>
                <div className="min-w-0 flex-1">
                  <Link href={`/u/${r.user.nickname}`} className="flex items-center gap-1.5 font-semibold hover:underline">{r.user.nickname}<PlanBadge plan={r.user.plan} /></Link>
                  <p className="text-caption text-fg-3">{SOURCES[r.source] ?? ""} · {timeAgo(r.createdAt)}</p>
                  {r.bio && <p className="mt-1 line-clamp-2 text-callout text-fg-2">{r.bio}</p>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" loading={busy === r.id} onClick={() => act(r, "decline")}>Decline</Button>
                  <Button size="sm" loading={busy === r.id} onClick={() => act(r, "accept")}><Check className="size-4" /> Accept</Button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-caption font-semibold tracking-wide text-fg-3 uppercase">Sent · {outgoing.length}</h2>
        {outgoing.length === 0 ? (
          <Card className="p-6 text-center text-callout text-fg-2">You have no pending requests.</Card>
        ) : (
          <Card className="divide-y divide-line">
            {outgoing.map((r) => (
              <div key={r.id} className="flex items-center gap-3 p-4">
                <Link href={`/u/${r.user.nickname}`}><Avatar src={r.user.avatarUrl} name={r.user.nickname} size={44} /></Link>
                <div className="min-w-0 flex-1">
                  <Link href={`/u/${r.user.nickname}`} className="font-semibold hover:underline">{r.user.nickname}</Link>
                  <p className="text-caption text-fg-3">Sent {timeAgo(r.createdAt)}</p>
                </div>
                <Button size="sm" variant="ghost" loading={busy === r.id} onClick={() => act(r, "cancel")}>Cancel</Button>
              </div>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}

// ─── Friends ─────────────────────────────────────────────────────────────
function FriendList({ onDiscover }: { onDiscover: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const { data, error, isLoading, mutate } = useSWR<{ items: FriendItem[] }>("/api/friends");
  const { start, busy } = useStartChat();
  const [q, setQ] = useState("");
  const [remove, setRemove] = useState<FriendItem | null>(null);
  const [removing, setRemoving] = useState(false);
  const items = useMemo(() => (data?.items ?? []).filter((f) => f.nickname.toLowerCase().includes(q.trim().toLowerCase())), [data, q]);
  if (isLoading) return <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>;
  if (error) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data?.items.length) {
    return <Empty icon={<Users />} title="No friends yet" text="Use Discover to find people with the same interests, or add people from their profile." action={<Button onClick={onDiscover}>Discover people</Button>} />;
  }
  const online = data.items.filter((f) => f.online).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-fg-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search friends" className="h-11 w-full rounded-field border border-line bg-surface pr-4 pl-11 text-body outline-none focus:border-accent" />
        </div>
        <Badge>{data.items.length} friends · {online} online</Badge>
      </div>
      <Card className="divide-y divide-line">
        {items.map((f) => (
          <div key={f.id} className="flex items-center gap-3 p-3.5">
            <Link href={`/u/${f.nickname}`} className="relative">
              <Avatar src={f.avatarUrl} name={f.nickname} size={46} />
              {f.online && <span className="absolute right-0 bottom-0 size-3.5 rounded-full border-2 border-surface bg-success" title="Online" />}
            </Link>
            <div className="min-w-0 flex-1">
              <Link href={`/u/${f.nickname}`} className="flex items-center gap-1.5 font-semibold hover:underline">{f.nickname}<PlanBadge plan={f.plan} /></Link>
              <p className="truncate text-caption text-fg-3">{[f.city, `Friends since ${dateOnly(f.since)}`].filter(Boolean).join(" · ")}</p>
            </div>
            <Button size="sm" variant="soft" loading={busy === f.id} onClick={() => start(f.id)}><MessageCircle className="size-4" /> <span className="hidden sm:inline">Message</span></Button>
            <Menu
              trigger={(p) => (
                <button {...p} type="button" aria-label="More" className="flex size-9 items-center justify-center rounded-full text-fg-3 hover:bg-surface-2"><MoreHorizontal className="size-5" /></button>
              )}
              items={[
                { label: "View profile", icon: <UserRound />, onSelect: () => router.push(`/u/${f.nickname}`) },
                { label: "Remove friend", icon: <UserMinus />, onSelect: () => setRemove(f), danger: true },
              ]}
            />
          </div>
        ))}
        {items.length === 0 && <p className="p-6 text-center text-callout text-fg-2">No friend called &ldquo;{q}&rdquo;.</p>}
      </Card>
      <Confirm
        open={!!remove}
        onClose={() => setRemove(null)}
        title={`Remove ${remove?.nickname ?? ""}?`}
        text="You'll stop being friends. They won't be notified, and existing chats stay until you leave them."
        confirmLabel="Remove"
        danger
        loading={removing}
        onConfirm={async () => {
          if (!remove) return;
          setRemoving(true);
          try {
            await api(`/api/friends/${remove.id}`, { method: "DELETE" });
            await mutate((d) => d && { items: d.items.filter((x) => x.id !== remove.id) }, { revalidate: false });
            setRemove(null);
          } catch (e) {
            toast.error(e);
          } finally {
            setRemoving(false);
          }
        }}
      />
    </div>
  );
}
