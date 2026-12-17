"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Globe, Hash, Lock, MapPin, Megaphone, MonitorSmartphone, Shuffle, Users, Volume2 } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, Card, Input, InterestIcon, Select, Textarea } from "@/components/ui/core";
import { CityPicker, CountrySelect, ImageDrop, useInterests } from "@/components/pickers";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { ACTIVITY_TYPES, AGE_POLICIES, type ActivityType, type AgePolicy } from "@/lib/constants";
import { LANGUAGES } from "@/lib/geo";
import { hueOf } from "@/lib/format";
import { cn } from "@/lib/cn";

export default function NewCommunityPage() {
  const me = useUser();
  const router = useRouter();
  const toast = useToast();
  const interests = useInterests();
  const [f, setF] = useState({ name: "", description: "", rules: "", categoryId: "", visibility: "public" as "public" | "private", agePolicy: (me.isMinor ? "minors_only" : "all_ages") as AgePolicy });
  const [place, setPlace] = useState({
    activityType: "online" as ActivityType,
    language: "",
    countryCode: "",
    city: { id: null as number | null, name: "" },
    schedule: false,
    frequency: "weekly" as "weekly" | "biweekly" | "monthly",
    weekday: 6,
    time: "10:00",
    postPolicy: "members" as "members" | "moderators",
  });
  const [avatar, setAvatar] = useState<{ id: string; url: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const policies = (Object.keys(AGE_POLICIES) as AgePolicy[]).filter((p) => (me.isMinor ? p !== "adults_only" : p !== "minors_only"));
  const category = interests?.find((i) => i.id === f.categoryId) ?? null;
  const submit = async () => {
    if (f.name.trim().length < 3) return setErrors({ name: "At least 3 characters" });
    const inPerson = place.activityType !== "online";
    if (inPerson && !place.countryCode) return setErrors({ countryCode: "Choose a country" });
    if (inPerson && place.city.id === null) return setErrors({ cityId: "Choose the city from the list" });
    if (place.activityType === "offline" && f.agePolicy === "all_ages") return setErrors({ agePolicy: "Offline communities are 18+ or for teens" });
    setBusy(true);
    setErrors({});
    try {
      const r = await api<{ id: string; slug: string }>("/api/communities", {
        body: {
          ...f,
          name: f.name.trim(),
          categoryId: f.categoryId || null,
          avatarId: avatar?.id ?? null,
          activityType: place.activityType,
          language: place.language || null,
          countryCode: place.countryCode || null,
          cityId: place.activityType === "online" ? null : place.city.id,
          schedule: place.schedule ? { frequency: place.frequency, weekday: place.weekday, time: place.time } : null,
          postPolicy: place.postPolicy,
        },
      });
      toast.success("Community created");
      router.replace(`/communities/${r.slug}`);
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      toast.error(e);
      setBusy(false);
    }
  };

  const preview = <CommunityPreview name={f.name} description={f.description} avatarUrl={avatar?.url ?? null} category={category} visibility={f.visibility} agePolicy={f.agePolicy} />;

  return (
    <>
      <PageHeader width="lg" title="New community" subtitle="A place for your people to plan, talk and meet" back />
      <PageBody width="lg">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <div className="space-y-4">
            <Step n={1} title="The basics" text="A name and an icon people will recognise.">
              <div className="flex items-start gap-4">
                <ImageDrop purpose="community_avatar" url={avatar?.url ?? null} onUploaded={(m) => setAvatar({ id: m.id, url: m.url })} onClear={() => setAvatar(null)} aspect="aspect-square" className="w-24 shrink-0" label="Icon" />
                <div className="min-w-0 flex-1 space-y-4">
                  <Input label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={60} error={errors.name} placeholder="Sunday Runners Berlin" />
                  <Select label="Category" optional value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })} hint="Helps people with the same interests find it.">
                    <option value="">No category</option>
                    {(interests ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </Select>
                </div>
              </div>
            </Step>
            <Step n={2} title="What it's about" text="Say who it's for and what you do together.">
              <div className="space-y-4">
                <Textarea label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={1000} counter rows={3} error={errors.description} placeholder="We run 8–10 km every Sunday morning, all paces welcome." />
                <Textarea label="Rules" optional value={f.rules} onChange={(e) => setF({ ...f, rules: e.target.value })} maxLength={2000} rows={3} placeholder="Be kind. No spam. Meet in public places." />
              </div>
            </Step>
            <Step n={3} title="How you meet" text="Online communities never need an ID check. In-person meetups do.">
              <div className="space-y-4">
                <div role="radiogroup" aria-label="How you meet" className="grid gap-2 sm:grid-cols-3">
                  {(Object.keys(ACTIVITY_TYPES) as ActivityType[]).map((v) => {
                    const on = place.activityType === v;
                    const icon = v === "online" ? <MonitorSmartphone /> : v === "offline" ? <MapPin /> : <Shuffle />;
                    return (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        data-testid={`activity-${v}`}
                        onClick={() => setPlace({ ...place, activityType: v })}
                        className={cn("press flex gap-3 rounded-field p-4 text-left transition-[background-color,box-shadow] duration-150 [&_svg]:size-5", on ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent)]" : "bg-surface-2 hover:bg-surface-3")}
                      >
                        <span className={cn("mt-0.5", on ? "text-accent" : "text-fg-3")}>{icon}</span>
                        <span><span className="block font-semibold">{ACTIVITY_TYPES[v].label}</span><span className="text-caption text-fg-2">{ACTIVITY_TYPES[v].description}</span></span>
                      </button>
                    );
                  })}
                </div>
                <Select label="Main language" optional value={place.language} onChange={(e) => setPlace({ ...place, language: e.target.value })}>
                  <option value="">Any language</option>
                  {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                </Select>
                {place.activityType !== "online" && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <CountrySelect value={place.countryCode} onChange={(v) => setPlace({ ...place, countryCode: v, city: v === place.countryCode ? place.city : { id: null, name: "" } })} error={errors.countryCode} />
                    <CityPicker countryCode={place.countryCode} value={place.city} onChange={(city) => setPlace({ ...place, city })} error={errors.cityId} hint="Only the city is public. Exact meeting places are shared per event with registered, verified attendees." />
                  </div>
                )}
                <label className="flex min-h-11 items-center gap-3 text-callout">
                  <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={place.schedule} onChange={(e) => setPlace({ ...place, schedule: e.target.checked })} />
                  <span className="inline-flex items-center gap-1.5"><CalendarClock className="size-4 text-fg-3" /> We meet on a regular schedule</span>
                </label>
                {place.schedule && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Select label="How often" value={place.frequency} onChange={(e) => setPlace({ ...place, frequency: e.target.value as typeof place.frequency })}>
                      <option value="weekly">Every week</option>
                      <option value="biweekly">Every two weeks</option>
                      <option value="monthly">Every month</option>
                    </Select>
                    <Select label="Day" value={String(place.weekday)} onChange={(e) => setPlace({ ...place, weekday: Number(e.target.value) })}>
                      {WEEKDAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}
                    </Select>
                    <Input label="Time" type="time" value={place.time} onChange={(e) => setPlace({ ...place, time: e.target.value })} />
                  </div>
                )}
                <Select label="Who can post in the community feed" value={place.postPolicy} onChange={(e) => setPlace({ ...place, postPolicy: e.target.value as "members" | "moderators" })}>
                  <option value="members">All members</option>
                  <option value="moderators">Only owners and moderators</option>
                </Select>
              </div>
            </Step>
            <Step n={4} title="Membership" text="Who can find it and who can join.">
              <div className="space-y-4">
                <div role="radiogroup" aria-label="Visibility" className="grid gap-2 sm:grid-cols-2">
                  {([["public", <Globe key="g" />, "Public", "Anyone can find, read and join."], ["private", <Lock key="l" />, "Private", "Members join after your approval."]] as const).map(([v, icon, label, text]) => {
                    const on = f.visibility === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setF({ ...f, visibility: v })}
                        className={cn("press flex gap-3 rounded-field p-4 text-left transition-[background-color,box-shadow] duration-150 [&_svg]:size-5", on ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent)]" : "bg-surface-2 hover:bg-surface-3")}
                      >
                        <span className={cn("mt-0.5", on ? "text-accent" : "text-fg-3")}>{icon}</span>
                        <span><span className="block font-semibold">{label}</span><span className="text-caption text-fg-2">{text}</span></span>
                      </button>
                    );
                  })}
                </div>
                <Select label="Age group" value={f.agePolicy} onChange={(e) => setF({ ...f, agePolicy: e.target.value as AgePolicy })} hint={AGE_POLICIES[f.agePolicy].description} error={errors.agePolicy}>
                  {policies.map((p) => <option key={p} value={p}>{AGE_POLICIES[p].label}</option>)}
                </Select>
              </div>
            </Step>
            <div className="lg:hidden">
              <p className="section-label mb-2 px-1">Preview</p>
              {preview}
            </div>
            <Button size="lg" block loading={busy} onClick={submit}><Hash className="size-5" /> Create community</Button>
          </div>
          <aside className="sticky top-[calc(var(--top)+24px)] self-start hidden lg:block" aria-label="Preview">
            <p className="section-label mb-2 px-1">Preview</p>
            {preview}
            <p className="mt-3 px-1 text-caption text-fg-3">This is how it appears in Communities and search. You can change everything later.</p>
          </aside>
        </div>
      </PageBody>
    </>
  );
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function Step({ n, title, text, children }: { n: number; title: string; text: string; children: ReactNode }) {
  return (
    <Card>
      <div className="mb-5 flex items-start gap-3">
        <span className="tabular flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-caption font-semibold text-accent">{n}</span>
        <div>
          <h2 className="text-title-3 font-semibold">{title}</h2>
          <p className="text-caption text-fg-3">{text}</p>
        </div>
      </div>
      {children}
    </Card>
  );
}

/** Live preview from the form state: the card people will see, and the channels it starts with. */
function CommunityPreview({ name, description, avatarUrl, category, visibility, agePolicy }: {
  name: string; description: string; avatarUrl: string | null; category: { name: string; icon: string } | null; visibility: "public" | "private"; agePolicy: AgePolicy;
}) {
  const title = name.trim() || "Your community";
  const hue = hueOf(title);
  const channels = [
    { icon: <Hash />, name: "general" },
    { icon: <Megaphone />, name: "announcements" },
    ...(agePolicy !== "all_ages" ? [{ icon: <Volume2 />, name: "lounge" }] : []),
  ];
  return (
    <div className="frame overflow-hidden">
      <div className="flex gap-3.5 p-4">
        <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[16px]" style={{ background: avatarUrl ? undefined : `color-mix(in srgb, hsl(${hue} 65% 55%) 18%, var(--surface-2))`, color: `hsl(${hue} 60% 58%)` }}>
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" className="size-full object-cover" />
          ) : category ? <InterestIcon name={category.icon} className="size-6" /> : <Hash className="size-6" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5">
            <span className={cn("truncate text-title-3 font-semibold", !name.trim() && "text-fg-3")}>{title}</span>
            {visibility === "private" && <Lock className="size-3.5 shrink-0 text-fg-3" aria-label="Private" />}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-fg-3">
            <span className="inline-flex items-center gap-0.5"><Users className="size-3" />1 member</span>
            {category && <span>{category.name}</span>}
            {agePolicy !== "all_ages" && <span>{AGE_POLICIES[agePolicy].label}</span>}
          </p>
          <p className={cn("mt-1.5 line-clamp-3 text-callout", description.trim() ? "text-fg-2" : "text-fg-3")}>{description.trim() || "Your description appears here."}</p>
        </div>
      </div>
      <div className="border-t border-line bg-[color-mix(in_srgb,var(--surface-2)_45%,transparent)] px-4 py-3">
        <p className="section-label mb-1.5">Starts with</p>
        <ul className="space-y-0.5">
          {channels.map((c) => (
            <li key={c.name} className="flex h-7 items-center gap-2 text-caption text-fg-2 [&_svg]:size-3.5 [&_svg]:text-fg-3">{c.icon}{c.name}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
