"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { BadgeCheck, CalendarPlus, Check, CheckCircle2, Circle, CreditCard, ExternalLink, FileWarning, ImagePlus, Megaphone, ShieldCheck, Sparkles, Trash2, X } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Avatar, Badge, Button, ButtonLink, Card, Empty, ErrorState, Input, Notice, SectionTitle, Skeleton, Textarea } from "@/components/ui/core";
import { DocumentUpload, ImageDrop, useUploader } from "@/components/pickers";
import { ClubStatusBadge, ScheduleEditor } from "@/components/groups";
import { VerificationTimeline, type VerificationEvent } from "@/components/verification-timeline";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";
import { formatEuro, PLANS } from "@/lib/constants";
import type { ClubDetail, ClubPhoto, ScheduleItem, UserMini } from "@/lib/types";

type Detail = { club: ClubDetail; canManage: boolean; isOwner: boolean; requestCount?: number };
type Member = Omit<UserMini, "role"> & { role: string; joinedAt: string; ageGroup?: string };
type JoinRequest = Omit<UserMini, "role"> & { message: string; requestedAt: string; ageGroup: string };
type Roster = { items: Member[]; requests?: JoinRequest[] };

export function ManageClub({ slug, billingCanceled }: { slug: string; billingCanceled: boolean }) {
  const { data, error, isLoading, mutate } = useSWR<Detail>(`/api/clubs/${slug}`);
  // Links like /manage#requests point at a card that only exists once loaded.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!data || scrolled.current) return;
    scrolled.current = true;
    const id = window.location.hash.slice(1);
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  }, [data]);
  return (
    <>
      <PageHeader title="Manage club" subtitle={data?.club.name} back={`/clubs/${slug}`} />
      <PageBody className="space-y-6">
        {isLoading ? <Skeleton className="h-64 rounded-card" /> : error ? <ErrorState error={error} retry={() => mutate()} /> : data && !data.canManage ? (
          <Empty icon={<ShieldCheck />} title="Only owners and managers can manage this club" />
        ) : data ? (
          <>
            {billingCanceled && <Notice tone="warning">Payment canceled. The Club plan was not activated.</Notice>}
            <StatusCard d={data} reload={() => mutate()} />
            <RequestsCard slug={slug} mode={data.club.membershipMode} reload={() => mutate()} />
            <EditCard key={data.club.id} d={data} reload={() => mutate()} />
            <PhotosCard slug={slug} />
            <MembersCard slug={slug} isOwner={data.isOwner} />
          </>
        ) : null}
      </PageBody>
    </>
  );
}

function StatusCard({ d, reload }: { d: Detail; reload: () => void }) {
  const me = useUser();
  const toast = useToast();
  const c = d.club;
  const [busy, setBusy] = useState(false);
  const steps = [
    { done: true, label: "Application sent" },
    { done: c.status !== "pending", label: c.status === "needs_info" ? "Review: the team needs more information" : "Review by the TOGETHER team" },
    { done: c.status === "verified", label: "Verified" },
    { done: c.status === "verified" && c.planActive, label: "Club plan active — your club is public" },
  ];
  const activate = async () => {
    setBusy(true);
    try {
      const r = await api<{ url: string | null; changed?: boolean }>("/api/billing/checkout", { body: { plan: "club", clubId: c.id } });
      if (r.url) window.location.assign(r.url);
      else {
        toast.success("Club plan active");
        reload();
        setBusy(false);
      }
    } catch (e) {
      toast.error(e);
      setBusy(false);
    }
  };
  return (
    <Card id="verification" className="scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-title-3 font-bold">Status</h2>
        <ClubStatusBadge status={c.status} />
      </div>
      <ol className="mt-4 space-y-2.5">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center gap-3 text-callout">
            {s.done ? <CheckCircle2 className="size-5 text-success" /> : <Circle className="size-5 text-line-strong" />}
            <span className={s.done ? "font-semibold" : "text-fg-2"}>{s.label}</span>
          </li>
        ))}
      </ol>
      {(c.status === "rejected" || c.status === "suspended") && c.statusReason && (
        <Notice tone="danger" className="mt-4"><strong>Reason:</strong> {c.statusReason}</Notice>
      )}
      {c.status === "under_review" && <Notice className="mt-4">We&apos;re reviewing your documents. You&apos;ll get an e-mail and a notification with the result.</Notice>}
      {c.status === "pending" && <Notice className="mt-4">Your application is in the queue. A person reviews every application, so it can take a few working days.</Notice>}
      {c.status === "verified" && !c.planActive && d.isOwner && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-accent-soft p-4">
          <div>
            <p className="flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-accent" /> Publish your club</p>
            <p className="text-caption text-fg-2">{PLANS.club.name} · from {formatEuro(PLANS.club.monthlyCents ?? 0)} per month · cancel anytime</p>
          </div>
          <Button loading={busy} onClick={activate} disabled={!me.emailVerified}><CreditCard className="size-4" /> Activate Club plan</Button>
        </div>
      )}
      {c.status === "verified" && c.planActive && (
        <div className="mt-5 flex flex-wrap gap-2">
          <ButtonLink href={`/events/new?club=${c.id}`} variant="soft" size="sm"><CalendarPlus className="size-4" /> New event</ButtonLink>
          <ButtonLink href={`/create?type=club_announcement&club=${c.id}`} variant="soft" size="sm"><Megaphone className="size-4" /> Announcement</ButtonLink>
          {d.isOwner && <ButtonLink href="/settings?tab=subscription" variant="ghost" size="sm"><CreditCard className="size-4" /> Billing</ButtonLink>}
        </div>
      )}
      {d.isOwner && c.status === "rejected" && <Resubmit slug={c.slug} reload={reload} />}
      {d.isOwner && <VerificationPanel slug={c.slug} status={c.status} reload={reload} />}
    </Card>
  );
}

type OwnerVerification = {
  status: string;
  reason: string | null;
  request: { status: string; submittedAt: string; infoRequest: string | null; infoRequestedAt: string | null; infoResponse: string | null; infoRespondedAt: string | null } | null;
  history: VerificationEvent[];
};

/** The owner's side of verification: answer open questions and see every step. */
function VerificationPanel({ slug, status, reload }: { slug: string; status: string; reload: () => void }) {
  const toast = useToast();
  const { data, mutate } = useSWR<OwnerVerification>(`/api/clubs/${slug}/verification`);
  const [answer, setAnswer] = useState("");
  const [docs, setDocs] = useState<({ id: string; name: string } | null)[]>([null]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [showHistory, setShowHistory] = useState(false);
  if (!data) return null;
  const send = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/api/clubs/${slug}/verification`, { method: "PATCH", body: { response: answer, documentIds: docs.filter(Boolean).map((d) => d!.id) } });
      toast.success("Sent to the review team");
      setAnswer("");
      setDocs([null]);
      await mutate();
      reload();
    } catch (e) {
      setError(e instanceof ApiError && e.fields?.response ? e.fields.response : e instanceof Error ? e.message : "Couldn't send");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-6 space-y-5 border-t border-line pt-5">
      {status === "needs_info" && data.request?.infoRequest && (
        <div className="space-y-4">
          <Notice tone="warning" icon={<FileWarning />}>
            <p className="font-semibold">The review team needs more information</p>
            <p className="mt-1 whitespace-pre-wrap">{data.request.infoRequest}</p>
          </Notice>
          <Textarea label="Your answer" value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={2000} counter rows={4} error={error} />
          {docs.map((d, i) => (
            <DocumentUpload
              key={i}
              label={i === 0 ? "Additional document" : "Another document"}
              hint="PDF or photo. Only the review team can open it."
              value={d}
              onUploaded={(v) => setDocs((xs) => { const next = xs.map((x, j) => (j === i ? v : x)); return next.length < 3 && next.every(Boolean) ? [...next, null] : next; })}
            />
          ))}
          <Button loading={busy} disabled={answer.trim().length < 5} onClick={send}>Send answer</Button>
        </div>
      )}
      <div>
        <button type="button" onClick={() => setShowHistory((v) => !v)} className="text-callout font-semibold text-accent">
          {showHistory ? "Hide verification history" : `Show verification history (${data.history.length})`}
        </button>
        {showHistory && <VerificationTimeline items={data.history} className="mt-4" />}
      </div>
    </div>
  );
}

function Resubmit({ slug, reload }: { slug: string; reload: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ ownerLegalName: "", ownerRole: "", ownerPhone: "", existenceProofUrl: "" });
  const [idDoc, setIdDoc] = useState<{ id: string; name: string } | null>(null);
  const [authDoc, setAuthDoc] = useState<{ id: string; name: string } | null>(null);
  const [existDoc, setExistDoc] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <div className="mt-6 space-y-4 border-t border-line pt-5">
      <h3 className="flex items-center gap-2 font-semibold"><FileWarning className="size-5 text-warning" /> Send new documents</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Your full legal name" value={f.ownerLegalName} onChange={(e) => setF({ ...f, ownerLegalName: e.target.value })} error={errors.ownerLegalName} />
        <Input label="Your role" value={f.ownerRole} onChange={(e) => setF({ ...f, ownerRole: e.target.value })} error={errors.ownerRole} />
      </div>
      <Input label="Your phone" value={f.ownerPhone} onChange={(e) => setF({ ...f, ownerPhone: e.target.value })} error={errors.ownerPhone} />
      <DocumentUpload label="ID document" value={idDoc} onUploaded={setIdDoc} />
      <DocumentUpload label="Proof of authority" value={authDoc} onUploaded={setAuthDoc} />
      <Input label="Public proof the club exists" optional value={f.existenceProofUrl} onChange={(e) => setF({ ...f, existenceProofUrl: e.target.value })} placeholder="https://" error={errors.existenceProofUrl} />
      <DocumentUpload label="…or a document (optional)" value={existDoc} onUploaded={setExistDoc} />
      <Button
        block
        loading={busy}
        disabled={!idDoc || !authDoc}
        onClick={async () => {
          setBusy(true);
          try {
            await api(`/api/clubs/${slug}/verification`, { body: { ...f, identityDocId: idDoc!.id, authorizationDocId: authDoc!.id, existenceDocId: existDoc?.id ?? null, confirmAccuracy: true } });
            toast.success("Documents sent for review");
            reload();
          } catch (e) {
            if (e instanceof ApiError && e.fields) setErrors(e.fields);
            toast.error(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        Send for review
      </Button>
    </div>
  );
}

function EditCard({ d, reload }: { d: Detail; reload: () => void }) {
  const toast = useToast();
  const c = d.club;
  const [f, setF] = useState({ description: c.description, contactEmail: c.contactEmail, contactPhone: c.contactPhone ?? "", website: c.website ?? "", venueName: c.venueName, venueAddress: c.venueAddress ?? "" });
  const [schedule, setSchedule] = useState<ScheduleItem[]>(c.schedule);
  const [mode, setMode] = useState(c.membershipMode);
  const [info, setInfo] = useState(c.membershipInfo);
  const [activities, setActivities] = useState<string[]>(c.activities);
  const [logo, setLogo] = useState<{ id: string | null; url: string | null } | null>(null);
  const [cover, setCover] = useState<{ id: string | null; url: string | null } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const addressChanged = d.isOwner && f.venueAddress.trim() !== (c.venueAddress ?? "") && f.venueAddress.trim().length > 0;
  return (
    <Card className="space-y-4">
      <SectionTitle>Club details</SectionTitle>
      <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
        <ImageDrop purpose="club_logo" url={logo ? logo.url : c.logoUrl} onUploaded={(m) => setLogo({ id: m.id, url: m.url })} onClear={() => setLogo({ id: null, url: null })} aspect="aspect-square" label="Logo" />
        <ImageDrop purpose="club_cover" url={cover ? cover.url : c.coverUrl} onUploaded={(m) => setCover({ id: m.id, url: m.url })} onClear={() => setCover({ id: null, url: null })} aspect="aspect-[16/7]" label="Cover" />
      </div>
      <Textarea label="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={3000} counter rows={5} error={errors.description} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Club e-mail" value={f.contactEmail} onChange={(e) => setF({ ...f, contactEmail: e.target.value })} error={errors.contactEmail} />
        <Input label="Phone" optional value={f.contactPhone} onChange={(e) => setF({ ...f, contactPhone: e.target.value })} error={errors.contactPhone} />
      </div>
      <Input label="Website" optional value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="https://" error={errors.website} />
      <Input label="Venue name" value={f.venueName} onChange={(e) => setF({ ...f, venueName: e.target.value })} error={errors.venueName} />
      {d.isOwner && (
        <Input label="Official address" value={f.venueAddress} onChange={(e) => setF({ ...f, venueAddress: e.target.value })} error={errors.venueAddress} hint="Changing the address of a verified club sends it back to review, and future events at the old address wait for approval." />
      )}
      {addressChanged && c.status === "verified" && <Notice tone="warning">Saving a new address starts a new review. Your club stays visible, but the new address is hidden until approved.</Notice>}
      <ActivitiesEditor value={activities} onChange={setActivities} />
      <div>
        <p className="mb-1.5 text-caption font-semibold text-fg-2">Regular times</p>
        <ScheduleEditor value={schedule} onChange={setSchedule} />
      </div>
      <div>
        <p className="mb-1.5 text-caption font-semibold text-fg-2">Who can join</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["open", "approval"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn("rounded-field p-3.5 text-left transition-[background-color,box-shadow]", mode === m ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent)]" : "bg-surface-2 hover:bg-surface-3")}
            >
              <span className="block font-semibold">{m === "open" ? "Open" : "With approval"}</span>
              <span className="mt-0.5 block text-caption text-fg-2">{m === "open" ? "People join right away." : "You approve each membership request."}</span>
            </button>
          ))}
        </div>
      </div>
      <Textarea label="Membership info" optional value={info} onChange={(e) => setInfo(e.target.value)} maxLength={1000} counter rows={3} hint="Fees, trial sessions, age groups, what to bring…" error={errors.membershipInfo} />
      <Button
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setErrors({});
          try {
            const body: Record<string, unknown> = {
              description: f.description,
              contactEmail: f.contactEmail,
              contactPhone: f.contactPhone,
              website: f.website,
              venueName: f.venueName,
              schedule,
              membershipMode: mode,
              membershipInfo: info,
              activities,
            };
            if (logo) body.logoId = logo.id;
            if (cover) body.coverId = cover.id;
            if (addressChanged) body.venueAddress = f.venueAddress.trim();
            const r = await api<{ status: string }>(`/api/clubs/${c.slug}`, { method: "PATCH", body });
            toast.success(r.status === "under_review" && c.status === "verified" ? "Saved. The new address is being reviewed." : "Saved");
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

function ActivitiesEditor({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const full = value.length >= 20;
  const add = () => {
    const t = draft.trim().replace(/\s+/g, " ");
    if (t.length >= 2 && !full && !value.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...value, t]);
    setDraft("");
  };
  return (
    <div>
      <p className="mb-1.5 text-caption font-semibold text-fg-2">Activities <span className="font-normal text-fg-3">· up to 20</span></p>
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map((a) => (
            <span key={a} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-1 pr-1 pl-3 text-caption font-semibold text-accent">
              {a}
              <button type="button" aria-label={`Remove ${a}`} onClick={() => onChange(value.filter((x) => x !== a))} className="flex size-6 items-center justify-center rounded-full hover:bg-accent/15">
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <div className="flex-1">
          <Input
            aria-label="Add an activity"
            value={draft}
            maxLength={40}
            disabled={full}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            placeholder="e.g. Youth training, Bouldering, Yoga for beginners"
          />
        </div>
        <Button variant="secondary" className="h-12" onClick={add} disabled={full || draft.trim().length < 2}>Add</Button>
      </div>
    </div>
  );
}

function RequestsCard({ slug, mode, reload }: { slug: string; mode: ClubDetail["membershipMode"]; reload: () => void }) {
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<Roster>(`/api/clubs/${slug}/members`);
  const [busy, setBusy] = useState<string | null>(null);
  const requests = data?.requests ?? [];
  if (mode === "open" && !requests.length) return null;
  const act = async (r: JoinRequest, action: "approve" | "decline") => {
    setBusy(r.id);
    try {
      await api(`/api/clubs/${slug}/members`, { method: "PATCH", body: { userId: r.id, action } });
      toast.success(action === "approve" ? `${r.nickname} is now a member` : "Request declined");
      await mutate();
      reload();
    } catch (e) {
      toast.error(e);
      void mutate();
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card id="requests" className="scroll-mt-24">
      <SectionTitle>Membership requests · {requests.length}</SectionTitle>
      {isLoading ? <Skeleton className="h-20" /> : !requests.length ? (
        <p className="text-callout text-fg-2">No open requests. New requests show up here, and you get a notification.</p>
      ) : (
        <ul className="divide-y divide-line">
          {requests.map((r) => (
            <li key={r.id} className="py-3">
              <div className="flex flex-wrap items-center gap-3">
                <Link href={`/u/${r.nickname}`}><Avatar src={r.avatarUrl} name={r.nickname} size={38} /></Link>
                <span className="min-w-0 flex-1">
                  <Link href={`/u/${r.nickname}`} className="font-semibold hover:underline">{r.nickname}</Link>
                  {r.ageGroup === "under_18" && <span className="ml-2 text-micro text-fg-3">under 18</span>}
                  <span className="block text-micro text-fg-3">Asked {timeAgo(r.requestedAt)}</span>
                </span>
                <span className="flex gap-1.5">
                  <Button size="sm" loading={busy === r.id} onClick={() => act(r, "approve")}><Check className="size-4" /> Approve</Button>
                  <Button size="sm" variant="ghost" className="text-danger" disabled={busy === r.id} onClick={() => act(r, "decline")}>Decline</Button>
                </span>
              </div>
              {r.message && <p className="mt-2 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-callout break-words whitespace-pre-wrap sm:ml-[50px]">{r.message}</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function PhotosCard({ slug }: { slug: string }) {
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<{ items: ClubPhoto[]; max: number }>(`/api/clubs/${slug}/photos`);
  const { upload, progress } = useUploader("club_photo");
  const input = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState("");
  const [adding, setAdding] = useState(false);
  const items = data?.items ?? [];
  const max = data?.max ?? 30;
  const add = async (files: File[]) => {
    setAdding(true);
    try {
      for (const f of files.slice(0, Math.max(0, max - items.length))) {
        const m = await upload(f);
        if (!m) break;
        await api(`/api/clubs/${slug}/photos`, { body: { mediaId: m.id, caption } });
      }
      setCaption("");
    } catch (e) {
      toast.error(e);
    } finally {
      setAdding(false);
      void mutate();
    }
  };
  const remove = async (p: ClubPhoto) => {
    try {
      await api(`/api/clubs/${slug}/photos?id=${p.id}`, { method: "DELETE" });
      void mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <Card id="photos" className="scroll-mt-24 space-y-4">
      <SectionTitle>Photo gallery · {items.length}/{max}</SectionTitle>
      <p className="text-callout text-fg-2">Photos appear on your club page. Only add photos you have the right to share, and ask people before showing them, especially children.</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Input label="Caption for the next photos" optional value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={140} placeholder="e.g. Summer tournament" />
        </div>
        <Button className="h-12" onClick={() => input.current?.click()} loading={adding} disabled={items.length >= max}>
          <ImagePlus className="size-4" /> {progress !== null ? `${Math.round(progress * 100)}%` : "Add photos"}
        </Button>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void add(files);
          }}
        />
      </div>
      {isLoading ? <Skeleton className="h-24" /> : items.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {items.map((p) => (
            <div key={p.id} className="group relative aspect-square overflow-hidden rounded-xl bg-surface-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.caption} className="size-full object-cover" />
              <button type="button" aria-label="Remove photo" onClick={() => remove(p)} className="absolute top-1.5 right-1.5 flex size-8 items-center justify-center rounded-full bg-black/60 text-white transition focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                <Trash2 className="size-4" />
              </button>
              {p.caption && <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-2 py-1 text-[11px] text-white">{p.caption}</span>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function MembersCard({ slug, isOwner }: { slug: string; isOwner: boolean }) {
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<Roster>(`/api/clubs/${slug}/members`);
  const act = async (m: Member, action: "promote" | "demote" | "remove") => {
    try {
      await api(`/api/clubs/${slug}/members`, { method: "PATCH", body: { userId: m.id, action } });
      mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <Card>
      <SectionTitle>Members · {data?.items.length ?? 0}</SectionTitle>
      {isLoading ? <Skeleton className="h-24" /> : !data?.items.length ? <p className="text-callout text-fg-2">No members yet.</p> : (
        <ul className="divide-y divide-line">
          {data.items.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <Link href={`/u/${m.nickname}`}><Avatar src={m.avatarUrl} name={m.nickname} size={38} /></Link>
              <span className="min-w-0 flex-1">
                <Link href={`/u/${m.nickname}`} className="font-semibold hover:underline">{m.nickname}</Link>
                {m.ageGroup === "under_18" && <span className="ml-2 text-micro text-fg-3">under 18</span>}
              </span>
              {m.role !== "member" && <Badge tone="accent">{m.role === "owner" ? "Owner" : "Manager"}</Badge>}
              {m.role !== "owner" && (
                <span className="flex gap-1">
                  {isOwner && m.role === "member" && m.ageGroup !== "under_18" && <Button size="sm" variant="ghost" onClick={() => act(m, "promote")}><BadgeCheck className="size-4" /> Make manager</Button>}
                  {isOwner && m.role === "manager" && <Button size="sm" variant="ghost" onClick={() => act(m, "demote")}>Remove manager</Button>}
                  {(isOwner || m.role === "member") && <Button size="sm" variant="ghost" className="text-danger" onClick={() => act(m, "remove")}>Remove</Button>}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 flex items-center gap-1.5 text-micro text-fg-3"><ExternalLink className="size-3.5" /> To transfer ownership, contact support from Settings → Help.</p>
    </Card>
  );
}
