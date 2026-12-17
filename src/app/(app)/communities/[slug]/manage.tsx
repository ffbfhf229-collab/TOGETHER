"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Check, Hash, Megaphone, Plus, Trash2, Volume2, X } from "lucide-react";
import { Avatar, Button, Card, Input, Select, SectionTitle, Skeleton, Switch, Textarea } from "@/components/ui/core";
import { Confirm } from "@/components/ui/overlay";
import { CityPicker, CountrySelect, ImageDrop, useInterests } from "@/components/pickers";
import { ACTIVITY_TYPES, type ActivityType } from "@/lib/constants";
import { LANGUAGES } from "@/lib/geo";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import type { Channel } from "@/lib/types";
import { Members } from "./view";
import type { CommunityMember, CommunityResponse } from "./types";

export function ManagePanel({ d, reload }: { d: CommunityResponse; reload: () => void }) {
  const c = d.community;
  return (
    <div className="space-y-5">
      {(c.visibility === "private" || c.pendingRequests > 0) && <Requests slug={c.slug} reload={reload} />}
      <Details key={c.id + c.name} d={d} reload={reload} />
      <Meeting key={`m-${c.id}-${c.activityType}-${c.cityId}`} d={d} reload={reload} />
      <Channels d={d} reload={reload} />
      <div>
        <SectionTitle>Banned members</SectionTitle>
        <Members slug={c.slug} myRole={c.myRole} status="banned" />
      </div>
      {c.myRole === "owner" && <Danger slug={c.slug} name={c.name} />}
    </div>
  );
}

function Requests({ slug, reload }: { slug: string; reload: () => void }) {
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<{ items: CommunityMember[] }>(`/api/communities/${slug}/members?status=pending`);
  const act = async (m: CommunityMember, action: "approve" | "reject") => {
    try {
      await api(`/api/communities/${slug}/members`, { method: "PATCH", body: { userId: m.id, action } });
      mutate();
      reload();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <Card>
      <SectionTitle>Join requests · {data?.items.length ?? 0}</SectionTitle>
      {isLoading ? <Skeleton className="h-16" /> : !data?.items.length ? <p className="text-callout text-fg-2">No open requests.</p> : (
        <ul className="divide-y divide-line">
          {data.items.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2.5">
              <Avatar src={m.avatarUrl} name={m.nickname} size={38} />
              <a href={`/u/${m.nickname}`} className="flex-1 font-semibold hover:underline">{m.nickname}</a>
              <Button size="sm" onClick={() => act(m, "approve")}><Check className="size-4" /> Approve</Button>
              <Button size="sm" variant="secondary" onClick={() => act(m, "reject")}><X className="size-4" /> Decline</Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Details({ d, reload }: { d: CommunityResponse; reload: () => void }) {
  const c = d.community;
  const toast = useToast();
  const interests = useInterests();
  const [f, setF] = useState({ name: c.name, description: c.description, rules: c.rules, categoryId: c.category?.id ?? "", private: c.visibility === "private" });
  const [avatar, setAvatar] = useState<{ id: string | null; url: string | null } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  return (
    <Card className="space-y-4">
      <SectionTitle>Details</SectionTitle>
      <div className="flex items-center gap-4">
        <ImageDrop purpose="community_avatar" url={avatar ? avatar.url : c.avatarUrl} onUploaded={(m) => setAvatar({ id: m.id, url: m.url })} onClear={() => setAvatar({ id: null, url: null })} aspect="aspect-square" className="w-24 shrink-0" label="Icon" />
        <Input label="Name" className="flex-1" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={60} error={errors.name} />
      </div>
      <Select label="Category" optional value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
        <option value="">No category</option>
        {(interests ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
      </Select>
      <Textarea label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={1000} counter rows={3} />
      <Textarea label="Rules" value={f.rules} onChange={(e) => setF({ ...f, rules: e.target.value })} maxLength={2000} rows={3} />
      <Switch checked={f.private} onChange={(v) => setF({ ...f, private: v })} label="Private community" description="New members need approval, and only members can read channels." />
      <Button
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setErrors({});
          try {
            await api(`/api/communities/${c.slug}`, {
              method: "PATCH",
              body: { name: f.name.trim(), description: f.description, rules: f.rules, categoryId: f.categoryId || null, visibility: f.private ? "private" : "public", ...(avatar ? { avatarId: avatar.id } : {}) },
            });
            toast.success("Saved");
            reload();
          } catch (e) {
            if (e instanceof ApiError && e.fields) setErrors(e.fields);
            toast.error(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        Save details
      </Button>
    </Card>
  );
}

/** How the community meets: online, offline or hybrid, its language, city and regular schedule. */
function Meeting({ d, reload }: { d: CommunityResponse; reload: () => void }) {
  const c = d.community;
  const toast = useToast();
  const owner = c.myRole === "owner";
  const [f, setF] = useState({
    activityType: (c.activityType ?? "online") as ActivityType,
    language: c.language ?? "",
    countryCode: c.countryCode ?? "",
    city: { id: c.cityId ?? null, name: c.city ?? "" },
    schedule: !!c.schedule,
    frequency: c.schedule?.frequency ?? ("weekly" as "weekly" | "biweekly" | "monthly"),
    weekday: c.schedule?.weekday ?? 6,
    time: c.schedule?.time ?? "10:00",
    postPolicy: c.postPolicy ?? "members",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const inPerson = f.activityType !== "online";
  return (
    <Card className="space-y-4">
      <SectionTitle>How you meet</SectionTitle>
      <Select label="Type" value={f.activityType} disabled={!owner} onChange={(e) => setF({ ...f, activityType: e.target.value as ActivityType })} hint={ACTIVITY_TYPES[f.activityType].description} error={errors.activityType}>
        {(Object.keys(ACTIVITY_TYPES) as ActivityType[]).map((t) => <option key={t} value={t}>{ACTIVITY_TYPES[t].label}</option>)}
      </Select>
      <Select label="Main language" optional value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })}>
        <option value="">Any language</option>
        {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
      </Select>
      {inPerson && (
        <div className="grid gap-4 sm:grid-cols-2">
          <CountrySelect value={f.countryCode} onChange={(v) => setF({ ...f, countryCode: v, city: v === f.countryCode ? f.city : { id: null, name: "" } })} error={errors.countryCode} />
          <CityPicker countryCode={f.countryCode} value={f.city} onChange={(city) => setF({ ...f, city })} error={errors.cityId} />
        </div>
      )}
      <Switch checked={f.schedule} onChange={(v) => setF({ ...f, schedule: v })} label="Regular schedule" description="Shown on the community page." />
      {f.schedule && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Select label="How often" value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value as typeof f.frequency })}>
            <option value="weekly">Every week</option>
            <option value="biweekly">Every two weeks</option>
            <option value="monthly">Every month</option>
          </Select>
          <Select label="Day" value={String(f.weekday)} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })}>
            {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((n, i) => <option key={n} value={i}>{n}</option>)}
          </Select>
          <Input label="Time" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
        </div>
      )}
      <Select label="Who can post in the community feed" value={f.postPolicy} disabled={!owner} onChange={(e) => setF({ ...f, postPolicy: e.target.value as "members" | "moderators" })}>
        <option value="members">All members</option>
        <option value="moderators">Only owners and moderators</option>
      </Select>
      <Button
        loading={busy}
        onClick={async () => {
          if (inPerson && f.city.id === null) return setErrors({ cityId: "Choose the city from the list" });
          setBusy(true);
          setErrors({});
          try {
            await api(`/api/communities/${c.slug}`, {
              method: "PATCH",
              body: {
                ...(owner ? { activityType: f.activityType, postPolicy: f.postPolicy } : {}),
                language: f.language || null,
                ...(inPerson ? { countryCode: f.countryCode || null, cityId: f.city.id } : {}),
                schedule: f.schedule ? { frequency: f.frequency, weekday: f.weekday, time: f.time } : null,
              },
            });
            toast.success("Saved");
            reload();
          } catch (e) {
            if (e instanceof ApiError && e.fields) setErrors(e.fields);
            toast.error(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        Save
      </Button>
    </Card>
  );
}

function Channels({ d, reload }: { d: CommunityResponse; reload: () => void }) {
  const c = d.community;
  const toast = useToast();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Channel["kind"]>("text");
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState<Channel | null>(null);
  const [editing, setEditing] = useState<{ id: string; topic: string } | null>(null);
  const create = async () => {
    setBusy(true);
    try {
      await api(`/api/communities/${c.slug}/channels`, { body: { name, kind, topic } });
      setName("");
      setTopic("");
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <SectionTitle>Channels</SectionTitle>
      <ul className="divide-y divide-line">
        {d.channels.map((ch) => (
          <li key={ch.id} className="flex items-center gap-3 py-2.5">
            <span className="text-fg-3 [&_svg]:size-5">{ch.kind === "voice" ? <Volume2 /> : ch.kind === "announcements" ? <Megaphone /> : <Hash />}</span>
            {editing?.id === ch.id ? (
              <form
                className="flex flex-1 gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api(`/api/channels/${ch.id}`, { method: "PATCH", body: { topic: editing.topic } });
                    setEditing(null);
                    reload();
                  } catch (err) {
                    toast.error(err);
                  }
                }}
              >
                <Input aria-label="Topic" className="flex-1" value={editing.topic} maxLength={200} onChange={(e) => setEditing({ id: ch.id, topic: e.target.value })} autoFocus />
                <Button type="submit" size="sm">Save</Button>
              </form>
            ) : (
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEditing({ id: ch.id, topic: ch.topic })} title="Edit topic">
                <span className="block font-semibold">{ch.name}</span>
                <span className="block truncate text-caption text-fg-3">{ch.topic || "Add a topic"}</span>
              </button>
            )}
            <Button variant="ghost" size="icon" aria-label={`Delete ${ch.name}`} onClick={() => setRemove(ch)}><Trash2 className="size-4" /></Button>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid gap-3 rounded-2xl bg-surface-2/60 p-3 sm:grid-cols-[1fr_150px]">
        <Input aria-label="Channel name" value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/\s+/g, "-"))} maxLength={32} placeholder="new-channel" leading={<Hash className="size-4" />} />
        <Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as Channel["kind"])}>
          <option value="text">Text</option>
          <option value="announcements">Announcements</option>
          {c.agePolicy !== "all_ages" && <option value="voice">Voice</option>}
        </Select>
        <Input aria-label="Topic" className="sm:col-span-2" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={200} placeholder="What's this channel for? (optional)" />
        <Button className="sm:col-span-2" variant="soft" disabled={!name} loading={busy} onClick={create}><Plus className="size-4" /> Add channel</Button>
      </div>
      {c.agePolicy === "all_ages" && <p className="mt-2 text-micro text-fg-3">Voice rooms are only available in 18+ or teen-only communities.</p>}
      <Confirm
        open={!!remove}
        onClose={() => setRemove(null)}
        title={`Delete ${remove?.name}?`}
        text="All messages in this channel are deleted. This can't be undone."
        confirmLabel="Delete channel"
        danger
        onConfirm={async () => {
          try {
            await api(`/api/channels/${remove!.id}`, { method: "DELETE" });
            setRemove(null);
            reload();
          } catch (e) {
            toast.error(e);
          }
        }}
      />
    </Card>
  );
}

function Danger({ slug, name }: { slug: string; name: string }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <SectionTitle>Delete community</SectionTitle>
      <p className="text-callout text-fg-2">Deletes all channels, messages and memberships. Events and announcements are removed too.</p>
      <Button variant="danger" className="mt-3" onClick={() => setOpen(true)}><Trash2 className="size-4" /> Delete community</Button>
      <Confirm
        open={open}
        onClose={() => setOpen(false)}
        title="Delete for everyone?"
        text={<>Type <strong>{name}</strong> to confirm. This can&apos;t be undone.</>}
        confirmLabel="Delete"
        danger
        loading={busy}
        onConfirm={async () => {
          if (typed.trim() !== name) return toast.error("The name doesn't match.");
          setBusy(true);
          try {
            await api(`/api/communities/${slug}`, { method: "DELETE" });
            toast.success("Community deleted");
            router.replace("/communities");
          } catch (e) {
            toast.error(e);
            setBusy(false);
          }
        }}
      >
        <Input className="mt-4" aria-label="Community name" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={name} />
      </Confirm>
    </Card>
  );
}
