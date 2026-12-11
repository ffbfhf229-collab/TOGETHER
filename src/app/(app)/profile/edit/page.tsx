"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { Lock, LocateFixed, Sparkles } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Button, Card, Input, Notice, Select, Skeleton, Textarea, ErrorState } from "@/components/ui/core";
import { AvatarUpload, CountrySelect, ImageDrop, InterestPicker, LanguagePicker } from "@/components/pickers";
import { useMe, useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";
import { AVAILABILITY, AVAILABILITY_IDS, GOALS, bioLimit, hasProfileExtras, interestLimit, type Availability } from "@/lib/constants";
import type { Interest } from "@/lib/types";

type MyProfile = {
  nickname: string; displayName: string | null; bio: string; avatarId: string | null; avatarUrl: string | null; coverId: string | null; coverUrl: string | null; accent: string | null;
  city: string | null; countryCode: string | null; languages: string[]; gender: string; goals: string[]; pinnedPostId: string | null; hasLocation: boolean; interests: Interest[];
  availability: Availability[];
};

export default function EditProfilePage() {
  const { data, error, isLoading, mutate } = useSWR<{ profile: MyProfile }>("/api/profile/me");
  return (
    <>
      <PageHeader title="Edit profile" back />
      <PageBody width="sm">
        {isLoading ? <Skeleton className="h-96 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : data ? <Form key="form" initial={data.profile} reload={() => mutate()} /> : null}
      </PageBody>
    </>
  );
}

const ACCENTS = ["#2f7bff", "#7c3aed", "#db2777", "#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#0ea5e9", "#111827"];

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
    city: initial.city ?? "",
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
        city: f.city.trim() || null,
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
      <Card className="space-y-5 p-5">
        <div className="flex items-center gap-5">
          <AvatarUpload name={f.nickname} url={avatar.url} onUploaded={(m) => setAvatar({ id: m.id, url: m.url })} />
          <div className="space-y-2">
            <p className="font-semibold">Profile photo</p>
            {avatar.id && <Button size="sm" variant="ghost" className="-ml-3" onClick={() => setAvatar({ id: null, url: null })}>Remove photo</Button>}
          </div>
        </div>
        <Input label="Display name" optional value={f.displayName} onChange={(e) => set("displayName", e.target.value)} maxLength={40} error={errors.displayName} hint="Your name as you like to be called. Your @nickname stays the same." />
        <Input label="Nickname" value={f.nickname} onChange={(e) => set("nickname", e.target.value.trim())} maxLength={24} error={errors.nickname} hint="3–24 letters, numbers, _ or ." />
        <Textarea label="Bio" value={f.bio} onChange={(e) => set("bio", e.target.value)} maxLength={bioLimit(me.plan)} counter rows={4} error={errors.bio} hint={extras ? undefined : "Plus members get 500 characters."} />
        <div className="grid gap-4 sm:grid-cols-2">
          <CountrySelect value={f.countryCode} onChange={(v) => set("countryCode", v)} error={errors.countryCode} />
          <Input label="City" value={f.city} onChange={(e) => set("city", e.target.value)} error={errors.city} />
        </div>
        <Select label="Gender" value={f.gender} onChange={(e) => set("gender", e.target.value)} hint="Only used for the Find Friends filter. Never shown.">
          <option value="unspecified">Prefer not to say</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
          <option value="diverse">Diverse</option>
        </Select>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex items-center justify-between">
          <p className="font-semibold">Profile look</p>
          {!extras && <Link href="/premium" className="inline-flex items-center gap-1 text-caption font-semibold text-accent"><Sparkles className="size-4" /> Plus</Link>}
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
        {!extras && <p className="flex items-center gap-2 text-caption text-fg-3"><Lock className="size-4" /> Cover images, accent colours and pinned posts come with Plus and Master.</p>}
      </Card>

      <Card className="space-y-4 p-5">
        <p className="font-semibold">Languages</p>
        <LanguagePicker value={f.languages} onChange={(v) => set("languages", v)} />
        {errors.languages && <p className="text-caption text-danger">{errors.languages}</p>}
      </Card>

      <Card className="space-y-4 p-5">
        <p className="font-semibold">Interests</p>
        <InterestPicker value={f.interests} onChange={(v) => set("interests", v)} min={1} max={interestLimit(me.plan)} />
        {errors.interests && <p className="text-caption text-danger">{errors.interests}</p>}
      </Card>

      <Card className="space-y-3 p-5">
        <div>
          <p className="font-semibold">When are you usually free?</p>
          <p className="mt-1 text-caption text-fg-3">Helps Planet introduce you to people with time at the same moments. Optional.</p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Usually free">
          {AVAILABILITY_IDS.map((a) => {
            const on = f.availability.includes(a);
            return (
              <button key={a} type="button" aria-pressed={on} onClick={() => set("availability", on ? f.availability.filter((x) => x !== a) : [...f.availability, a])} className={cn("h-10 rounded-full border px-4 text-callout font-medium transition", on ? "border-accent bg-accent-soft text-accent" : "border-line hover:bg-surface-2")}>
                {AVAILABILITY[a]}
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="space-y-3 p-5">
        <p className="font-semibold">Goals</p>
        <div className="flex flex-wrap gap-2">
          {GOALS.map((g) => {
            const on = f.goals.includes(g.id);
            return (
              <button key={g.id} type="button" onClick={() => set("goals", on ? f.goals.filter((x) => x !== g.id) : [...f.goals, g.id])} className={cn("h-10 rounded-full border px-4 text-callout font-medium transition", on ? "border-accent bg-accent-soft text-accent" : "border-line hover:bg-surface-2")}>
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

      <div className="sticky bottom-[calc(var(--dock)+8px)] z-10 lg:bottom-4">
        <Button size="lg" block loading={busy} onClick={save} className="shadow-pop">Save changes</Button>
      </div>
    </div>
  );
}
