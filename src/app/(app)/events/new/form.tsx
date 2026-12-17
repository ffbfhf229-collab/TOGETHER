"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import Link from "next/link";
import { BadgeCheck, CalendarPlus, Hash, Lock, MapPin, ShieldAlert, Shuffle, Video } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, ButtonLink, Card, Empty, Input, Notice, Select, Skeleton, Switch, Tabs, Textarea } from "@/components/ui/core";
import { CityPicker, CountrySelect, ImageDrop, useInterests } from "@/components/pickers";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { toLocalInput } from "@/lib/format";
import { AGE_POLICIES, VENUE_KINDS, type AgePolicy, type VenueKind } from "@/lib/constants";
import type { ClubSummary, CommunitySummary } from "@/lib/types";

type Org = { key: string; kind: "club" | "community"; id: string; name: string; agePolicy?: AgePolicy; city?: string; activityType?: string; countryCode?: string | null; cityId?: number | null };

export function NewEventForm({ initialClub, initialCommunity }: { initialClub: string | null; initialCommunity: string | null }) {
  const me = useUser();
  const router = useRouter();
  const toast = useToast();
  const interests = useInterests();
  const clubs = useSWR<{ items: ClubSummary[] }>("/api/clubs?mine=1");
  const communities = useSWR<{ items: CommunitySummary[] }>("/api/communities?mine=1");
  const orgs = useMemo<Org[]>(() => [
    ...(clubs.data?.items ?? []).filter((c) => (c.myRole === "owner" || c.myRole === "manager") && c.status === "verified" && c.planActive).map((c) => ({ key: `club:${c.id}`, kind: "club" as const, id: c.id, name: c.name, city: c.city })),
    ...(communities.data?.items ?? []).filter((c) => (c.myRole === "owner" || c.myRole === "moderator") && c.status === "active").map((c) => ({ key: `community:${c.id}`, kind: "community" as const, id: c.id, name: c.name, agePolicy: c.agePolicy, activityType: c.activityType, countryCode: c.countryCode, cityId: c.cityId, city: c.city ?? undefined })),
  ], [clubs.data, communities.data]);
  const [picked, setPicked] = useState<string | null>(initialClub ? `club:${initialClub}` : initialCommunity ? `community:${initialCommunity}` : null);
  const org = orgs.find((o) => o.key === picked) ?? orgs[0] ?? null;

  const [f, setF] = useState(() => ({ title: "", description: "", categoryId: "", startsAt: defaultStart(), endsAt: "", venueName: "", address: "", city: "", maxParticipants: "", rules: "", agePolicy: "all_ages" as AgePolicy }));
  const [useClubVenue, setUseClubVenue] = useState(true);
  const [where, setWhere] = useState<"in_person" | "online" | "hybrid">("in_person");
  const [venueKind, setVenueKind] = useState<VenueKind | "">("");
  const [place, setPlace] = useState<{ countryCode: string; city: { id: number | null; name: string } } | null>(null);
  const [onlineUrl, setOnlineUrl] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const verification = useSWR<{ verification: { available: boolean; approvedForOffline: boolean } }>("/api/verification");
  const onlineOnlyCommunity = org?.kind === "community" && org.activityType === "online";
  const effWhere = onlineOnlyCommunity ? "online" : where;
  const online = effWhere === "online";
  const hybrid = effWhere === "hybrid";
  const communityMeetup = org?.kind === "community" && !online;
  // The community's own city is the default place for its meetups.
  const pl = place ?? { countryCode: org?.countryCode ?? "", city: { id: org?.cityId ?? null, name: org?.kind === "community" ? org.city ?? "" : "" } };
  const [cover, setCover] = useState<{ id: string; url: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const loading = clubs.isLoading || communities.isLoading;
  const forcedPolicy = org?.kind === "community" && org.agePolicy && org.agePolicy !== "all_ages" ? org.agePolicy : null;
  const policies = (Object.keys(AGE_POLICIES) as AgePolicy[]).filter((p) => (me.isMinor ? p !== "adults_only" : p !== "minors_only") && !(communityMeetup && p === "all_ages"));
  const agePolicy: AgePolicy = forcedPolicy ?? (communityMeetup && f.agePolicy === "all_ages" ? policies[0] ?? "adults_only" : f.agePolicy);

  const submit = async () => {
    if (!org) return;
    const e: Record<string, string> = {};
    if (f.title.trim().length < 3) e.title = "At least 3 characters";
    if (!f.startsAt || new Date(f.startsAt).getTime() < Date.now()) e.startsAt = "Pick a time in the future";
    if (f.endsAt && new Date(f.endsAt) <= new Date(f.startsAt)) e.endsAt = "Must be after the start";
    const ownVenue = !online && (org.kind === "community" || !useClubVenue);
    if (ownVenue && f.venueName.trim().length < 2) e.venueName = "Required";
    if (ownVenue && !communityMeetup && !f.city.trim()) e.city = "Required";
    if (communityMeetup && !venueKind) e.venueKind = "Choose the kind of public place";
    if (communityMeetup && pl.city.id === null) e.cityId = "Choose the city from the list";
    if (communityMeetup && f.address.trim() && f.address.trim().length < 8) e.address = "Enter the full address";
    if (!online && org.kind === "club" && !useClubVenue && f.address.trim().length < 8) e.address = "Enter the full address";
    if ((online || hybrid) && !/^https:\/\/[^\s]+\.[^\s]+/.test(onlineUrl.trim())) e.onlineUrl = "Enter the full https:// link to join";
    if (f.maxParticipants && !(Number(f.maxParticipants) >= 1)) e.maxParticipants = "At least 1";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await api<{ id: string; venueStatus: string }>("/api/events", {
        body: {
          ...(org.kind === "club" ? { clubId: org.id } : { communityId: org.id }),
          title: f.title.trim(),
          description: f.description,
          categoryId: f.categoryId || null,
          startsAt: new Date(f.startsAt).toISOString(),
          endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : undefined,
          venueName: online ? "Online" : ownVenue ? f.venueName.trim() : org.name,
          useClubVenue: org.kind === "club" && !online ? useClubVenue : false,
          address: !online && org.kind === "club" && !useClubVenue ? f.address.trim() : communityMeetup && f.address.trim() ? f.address.trim() : undefined,
          city: online ? "Online" : communityMeetup ? pl.city.name || "-" : ownVenue ? f.city.trim() : org.city ?? "-",
          online,
          hybrid,
          onlineUrl: online || hybrid ? onlineUrl.trim() : undefined,
          ...(communityMeetup ? { venueKind, cityId: pl.city.id ?? undefined, countryCode: pl.countryCode || undefined } : {}),
          maxParticipants: f.maxParticipants ? Number(f.maxParticipants) : undefined,
          coverId: cover?.id ?? null,
          rules: f.rules,
          agePolicy,
          requiresVerification: communityMeetup ? true : verifiedOnly,
        },
      });
      toast.success(r.venueStatus === "pending" ? "Event published. The address appears once our team approves the venue." : "Event published");
      router.replace(`/events/${r.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      toast.error(err);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader width="sm" title="New event" back />
      <PageBody width="sm" className="space-y-5">
        {loading ? (
          <Skeleton className="h-72 rounded-card" />
        ) : !org ? (
          <Empty
            icon={<CalendarPlus />}
            title="Nothing to organise for yet"
            text="Events are published by verified clubs with an active Club plan, and by community owners and moderators."
            action={<div className="flex flex-wrap justify-center gap-2"><ButtonLink href="/communities/new" variant="soft">Start a community</ButtonLink>{!me.isMinor && <ButtonLink href="/clubs/apply" variant="soft">Register a club</ButtonLink>}</div>}
          />
        ) : (
          <>
            <Card className="space-y-4">
              <Select label="Organiser" value={org.key} onChange={(e) => setPicked(e.target.value)}>
                {orgs.map((o) => <option key={o.key} value={o.key}>{o.kind === "club" ? "Club · " : "Community · "}{o.name}</option>)}
              </Select>
              <ImageDrop purpose="event_cover" url={cover?.url ?? null} onUploaded={(m) => setCover({ id: m.id, url: m.url })} onClear={() => setCover(null)} aspect="aspect-[2/1]" label="Add a cover image" />
              <Input label="Title" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={120} error={errors.title} placeholder="Open training, tournament, meetup…" />
              <Select label="Category" optional value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                <option value="">No category</option>
                {(interests ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </Select>
              <Textarea label="Description" optional value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={3000} counter rows={4} error={errors.description} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Starts" type="datetime-local" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} error={errors.startsAt} />
                <Input label="Ends" optional type="datetime-local" value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} error={errors.endsAt} />
              </div>
            </Card>

            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-[17px] font-semibold">{online ? <Video className="size-5 text-accent" /> : hybrid ? <Shuffle className="size-5 text-accent" /> : <MapPin className="size-5 text-accent" />} Place</h2>
                {!onlineOnlyCommunity && (
                  <Tabs value={effWhere} onChange={setWhere} items={[{ value: "in_person", label: <><MapPin /> In person</> }, { value: "online", label: <><Video /> Online</> }, { value: "hybrid", label: <><Shuffle /> Hybrid</> }]} />
                )}
              </div>
              {onlineOnlyCommunity && <Notice icon={<Video />}>This community meets online, so its events are online. The owner can switch it to hybrid under Manage to plan meetups.</Notice>}
              {(online || hybrid) && (
                <>
                  <Input label="Link to join" type="url" inputMode="url" value={onlineUrl} onChange={(e) => setOnlineUrl(e.target.value)} maxLength={500} error={errors.onlineUrl} placeholder="https://meet.example.com/your-room" hint="A video call or stream link. Shortened links aren't allowed." />
                  <Notice icon={<Lock />}>Only people who register see the link. Everyone else sees &quot;Online&quot;.</Notice>
                </>
              )}
              {online ? null : org.kind === "club" ? (
                <>
                  <Switch checked={useClubVenue} onChange={setUseClubVenue} label="At our official venue" description="The verified club address is shown right away." />
                  {!useClubVenue && (
                    <>
                      <Notice icon={<BadgeCheck />}>Other venues are checked by our team first. After approval, only registered participants see the address.</Notice>
                      <Input label="Venue name" value={f.venueName} onChange={(e) => set("venueName", e.target.value)} maxLength={100} error={errors.venueName} />
                      <Input label="Address" value={f.address} onChange={(e) => set("address", e.target.value)} maxLength={200} error={errors.address} hint="Public venues only: sports grounds, halls, cafés. Never a private home." />
                      <Input label="City" value={f.city} onChange={(e) => set("city", e.target.value)} error={errors.city} />
                    </>
                  )}
                </>
              ) : (
                <>
                  {verification.data && !verification.data.verification.approvedForOffline && (
                    <Notice tone="warning" icon={<ShieldAlert />} data-testid="offline-verification-needed">
                      In-person meetups need organisers and attendees approved for offline activities. <Link href="/safety" className="font-semibold underline">Verify under Trust &amp; Safety</Link>.
                    </Notice>
                  )}
                  <Select label="Kind of public place" value={venueKind} onChange={(e) => setVenueKind(e.target.value as VenueKind)} error={errors.venueKind}>
                    <option value="">Choose…</option>
                    {(Object.keys(VENUE_KINDS) as VenueKind[]).map((k) => <option key={k} value={k}>{VENUE_KINDS[k]}</option>)}
                  </Select>
                  <Input label="Public meeting point" value={f.venueName} onChange={(e) => set("venueName", e.target.value)} maxLength={100} error={errors.venueName} placeholder="Main entrance, City Library" />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <CountrySelect value={pl.countryCode} onChange={(v) => setPlace({ countryCode: v, city: v === pl.countryCode ? pl.city : { id: null, name: "" } })} error={errors.countryCode} />
                    <CityPicker countryCode={pl.countryCode} value={pl.city} onChange={(city) => setPlace({ ...pl, city })} error={errors.cityId} />
                  </div>
                  <Input label="Exact address" optional value={f.address} onChange={(e) => set("address", e.target.value)} maxLength={200} error={errors.address} hint="Only for you and our team until approved; then only registered, verified attendees see it. Never a private home." />
                </>
              )}
            </Card>

            <Card className="space-y-4">
              <h2 className="text-[17px] font-semibold">Participants</h2>
              <Input label="Maximum participants" optional type="number" min={1} inputMode="numeric" value={f.maxParticipants} onChange={(e) => set("maxParticipants", e.target.value)} error={errors.maxParticipants} />
              {forcedPolicy ? (
                <Notice icon={<Hash />}>This community is {AGE_POLICIES[forcedPolicy].label.toLowerCase()}, so the event is too.</Notice>
              ) : (
                <Select label="Who can join" value={agePolicy} onChange={(e) => set("agePolicy", e.target.value as AgePolicy)} hint={communityMeetup ? "In-person meetups are either 18+ or for teens." : AGE_POLICIES[agePolicy].description} error={errors.agePolicy}>
                  {policies.map((p) => <option key={p} value={p}>{AGE_POLICIES[p].label}</option>)}
                </Select>
              )}
              {communityMeetup ? (
                <Notice icon={<BadgeCheck />}>Only members approved for offline activities can register.</Notice>
              ) : verification.data?.verification.available && (
                <Switch checked={verifiedOnly} onChange={setVerifiedOnly} label="Verified participants only" description="Only people who completed identity and age verification can register." />
              )}
              <Textarea label="Rules and what to bring" optional value={f.rules} onChange={(e) => set("rules", e.target.value)} maxLength={2000} rows={3} />
            </Card>

            <Button size="lg" block loading={busy} onClick={submit}><CalendarPlus className="size-5" /> Publish event</Button>
          </>
        )}
      </PageBody>
    </>
  );
}

function defaultStart() {
  const d = new Date(Date.now() + 3 * 86400_000);
  d.setHours(18, 0, 0, 0);
  return toLocalInput(d);
}
