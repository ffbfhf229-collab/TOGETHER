"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { Lock, LocateFixed, Sparkles } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, Card, Input, Notice, Select, Skeleton, Textarea, ErrorState } from "@/components/ui/core";
import { AvatarUpload, CityPicker, CountrySelect, ImageDrop, InterestPicker, LanguagePicker } from "@/components/pickers";
import { useMe, useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";
import { AVAILABILITY, AVAILABILITY_IDS, GOALS, bioLimit, hasProfileExtras, interestLimit, type Availability } from "@/lib/constants";
import type { Interest } from "@/lib/types";

type MyProfile = {
  nickname: string; displayName: string | null; bio: string; avatarId: string | null; avatarUrl: string | null; coverId: string | null; coverUrl: string | null; accent: string | null;
  city: string | null; cityId?: number | null; countryCode: string | null; languages: string[]; gender: string; goals: string[]; pinnedPostId: string | null; hasLocation: boolean; interests: Interest[];
  availability: Availability[];
};

export default function EditProfilePage() {
  const { data, error, isLoading, mutate } = useSWR<{ profile: MyProfile }>("/api/profile/me");
  return (
    <>
      <PageHeader width="sm" title="Edit profile" back />
      <PageBody width="sm">
        {isLoading ? <Skeleton className="h-96 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : data ? <Form key="form" initial={data.profile} reload={() => mutate()} /> : null}
      </PageBody>
    </>
  );
}

const ACCENTS = ["#5a14fb", "#7c3aed", "#db2777", "#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#0ea5e9", "#111827"];

function Form({ initial, reload }: { initial: MyProfile; reload: () => void }) {
  const me = useUser();
  const { refresh } = useMe();
  const router = useRouter();
  const toast = useToast();
  const extras = hasProfileExtras(me.plan);
  const [f, setF] = useState({
    nickname: initial.nickname,
    displayName: initial.displayName ?? "",
    bio: initial.bio,
    city: { id: initial.cityId ?? null, name: initial.city ?? "" },
    countryCode: initial.countryCode ?? "",
    languages: initial.languages,
    availability: initial.availability ?? [],
    gender: initial.gender,
    goals: initial.goals,
    interests: initial.interests.map((i) => i.id),
    accent: initial.accent,
  });
  const [avatar, setAvatar] = useState<{ id: string | null; url: string | null }>({ id: initial.avatarId, url: initial.avatarUrl });
  const [cover, setCover] = useState<{ id: string | null; url: string | null }>({ id: initial.coverId, url: initial.coverUrl });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const body: Record<string, unknown> = {
        displayName: f.displayName.trim() || null,
        bio: f.bio,
        ...(f.city.id !== null ? { cityId: f.city.id } : f.city.name ? {} : { city: null }),
        countryCode: f.countryCode || null,
        languages: f.languages,
        availability: f.availability,
        gender: f.gender,
        goals: f.goals,
        interests: f.interests,
        avatarId: avatar.id,
      };
      if (f.nickname !== initial.nickname) body.nickname = f.nickname;
      if (extras) {
        body.coverId = cover.id;
        body.accent = f.accent;
      }
      await api("/api/profile/me", { method: "PATCH", body });
      await refresh();
      reload();
      toast.success("Profile saved");
      router.push(`/u/${f.nickname}`);
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      toast.error(e);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card className="space-y-5">
        <div className="flex items-center gap-5">
          <AvatarUpload name={f.nickname} url={avatar.url} onUploaded={(m) => setAvatar({ id: m.id, url: m.url })} />
          <div className="space-y-2">
            <p className="font-semibold">Profile photo</p>
            {avatar.id && <Button size="sm" variant="ghost" className="-ml-3" onClick={() => setAvatar({ id: null, url: null })}>Remove photo</Button>}
          </div>
        </div>
        <Input label="Display name" optional value={f.displayName} onChange={(e) => set("displayName", e.target.value)} maxLength={40} error={errors.displayName} hint="Your name as you like to be called. Your @nickname stays the same." />
        <Input label="Nickname" value={f.nickname} onChange={(e) => set("nickname", e.target.value.trim())} maxLength={24} error={errors.nickname} hint="3–24 letters, numbers, _ or ." />
        <Textarea label="Bio" value={f.bio} onChange={(e) => set("bio", e.target.value)} maxLength={bioLimit(me.plan)} counter rows={4} error={errors.bio} hint={extras ? undefined : `Premium members get ${bioLimit("premium")} characters.`} />
        <div className="grid gap-4 sm:grid-cols-2">
          <CountrySelect value={f.countryCode} onChange={(v) => setF((x) => ({ ...x, countryCode: v, city: v === x.countryCode ? x.city : { id: null, name: "" } }))} error={errors.countryCode} />
          <CityPicker countryCode={f.countryCode} value={f.city} onChange={(v) => set("city", v)} error={errors.city} />
        </div>
        <Select label="Gender" value={f.gender} onChange={(e) => set("gender", e.target.value)} hint="Only used for the Find Friends filter. Never shown.">
          <option value="unspecified">Prefer not to say</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
          <option value="diverse">Diverse</option>
        </Select>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-title-3 font-bold">Profile look</h2>
          {!extras && <Link href="/premium" className="inline-flex items-center gap-1 text-caption font-semibold text-accent"><Sparkles className="size-4" /> Premium</Link>}
        </div>
        <div className={cn(!extras && "pointer-events-none opacity-50")}>
          <ImageDrop purpose="cover" url={cover.url} onUploaded={(m) => setCover({ id: m.id, url: m.url })} onClear={() => setCover({ id: null, url: null })} label="Add a cover image" />
          <p className="mt-4 mb-2 text-caption font-semibold text-fg-2">Accent colour</p>
          <div className="flex flex-wrap gap-2">
            {ACCENTS.map((c) => (
              <button key={c} type="button" aria-label={`Accent ${c}`} onClick={() => set("accent", f.accent === c ? null : c)} className={cn("size-9 rounded-full transition", f.accent === c ? "ring-2 ring-fg ring-offset-2 ring-offset-surface" : "hover:scale-110")} style={{ background: c }} />
            ))}
          </div>
        </div>
        {!extras && <p className="flex items-center gap-2 text-caption text-fg-3"><Lock className="size-4" /> Cover images, accent colours and pinned posts come with TOGETHER PREMIUM.</p>}
      </Card>

      <Card className="space-y-4">
        <h2 className="text-title-3 font-bold">Languages</h2>
        <LanguagePicker value={f.languages} onChange={(v) => set("languages", v)} />
        {errors.languages && <p className="text-caption text-danger">{errors.languages}</p>}
      </Card>

      <Card className="space-y-4">
        <h2 className="text-title-3 font-bold">Interests</h2>
        <InterestPicker value={f.interests} onChange={(v) => set("interests", v)} min={1} max={interestLimit(me.plan)} />
        {errors.interests && <p className="text-caption text-danger">{errors.interests}</p>}
      </Card>

      <Card className="space-y-3">
        <div>
          <h2 className="text-title-3 font-bold">When are you usually free?</h2>
          <p className="mt-1 text-caption text-fg-3">Helps Planet introduce you to people with time at the same moments. Optional.</p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Usually free">
          {AVAILABILITY_IDS.map((a) => {
            const on = f.availability.includes(a);
            return (
              <button key={a} type="button" aria-pressed={on} onClick={() => set("availability", on ? f.availability.filter((x) => x !== a) : [...f.availability, a])} className={cn("h-10 rounded-full px-4 text-callout font-medium transition-colors", on ? "bg-accent text-on-accent" : "bg-surface-2 hover:bg-surface-3")}>
                {AVAILABILITY[a]}
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-title-3 font-bold">Goals</h2>
        <div className="flex flex-wrap gap-2">
          {GOALS.map((g) => {
            const on = f.goals.includes(g.id);
            return (
              <button key={g.id} type="button" onClick={() => set("goals", on ? f.goals.filter((x) => x !== g.id) : [...f.goals, g.id])} className={cn("h-10 rounded-full px-4 text-callout font-medium transition-colors", on ? "bg-accent text-on-accent" : "bg-surface-2 hover:bg-surface-3")}>
                {g.label}
              </button>
            );
          })}
        </div>
      </Card>

      {initial.pinnedPostId && extras && (
        <Notice>
          You have a pinned post.{" "}
          <button
            type="button"
            className="font-semibold text-accent"
            onClick={async () => {
              try {
                await api("/api/profile/me", { method: "PATCH", body: { pinnedPostId: null } });
                toast.success("Post unpinned");
                reload();
              } catch (e) {
                toast.error(e);
              }
            }}
          >
            Unpin it
          </button>
        </Notice>
      )}
      {initial.hasLocation && (
        <Notice icon={<LocateFixed />}>
          An approximate location is saved for the distance filter.{" "}
          <button
            type="button"
            className="font-semibold text-accent"
            onClick={async () => {
              await api("/api/profile/location", { method: "DELETE" }).catch(() => null);
              toast.success("Location removed");
              reload();
            }}
          >
            Remove it
          </button>
        </Notice>
      )}

      <div className="save-bar">
        <Link href="/profile/customize" className="text-callout font-semibold text-accent">Frames, name styles and themes</Link>
        <Button loading={busy} onClick={save}>Save changes</Button>
      </div>
    </div>
  );
}
