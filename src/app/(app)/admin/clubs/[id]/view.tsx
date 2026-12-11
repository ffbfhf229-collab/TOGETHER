"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ExternalLink, FileText, ShieldAlert } from "lucide-react";
import { AdminPage, PromptDialog, fmtDate } from "@/components/admin";
import { Badge, Button, Card, ErrorState, Notice, SectionTitle, Skeleton, Textarea } from "@/components/ui/core";
import { ClubStatusBadge, ScheduleView } from "@/components/groups";
import { VerificationTimeline, type VerificationEvent } from "@/components/verification-timeline";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import type { ClubStatus } from "@/lib/constants";
import type { ScheduleItem } from "@/lib/types";

type Checks = { identity: boolean; organization: boolean; existence: boolean };
type Verification = {
  id: string; status: string; ownerLegalName: string; ownerRole: string; ownerPhone: string; documents: { label: string; url: string }[]; existenceProofUrl: string | null;
  checks: Checks; reviewerNotes: string | null; decisionReason: string | null; decidedAt: string | null; documentsPurgedAt: string | null; createdAt: string; reviewer: string | null;
  infoRequest: string | null; infoRequestedAt: string | null; infoResponse: string | null; infoRespondedAt: string | null;
};
type Detail = {
  club: {
    id: string; slug: string; name: string; description: string; city: string; countryCode: string; venueName: string; venueAddress: string; schedule: ScheduleItem[];
    contactEmail: string; contactPhone: string | null; website: string | null; organizationName: string; organizationType: string; registrationNumber: string | null;
    status: ClubStatus; statusReason: string | null; verifiedAt: string | null; planActive: boolean; memberCount: number; createdAt: string; logoUrl: string | null;
    owner: { id: string; nickname: string; email: string; age: number; emailVerified: boolean; createdAt: string; status: string } | null;
    subscription: { status: string; current_period_end: string | null } | null;
  };
  verifications: Verification[];
  history: VerificationEvent[];
};

export function AdminClub({ id }: { id: string }) {
  const { data, error, isLoading, mutate } = useSWR<Detail>(`/api/admin/clubs/${id}`);
  if (isLoading) return <AdminPage title="Club"><Skeleton className="h-96 rounded-card" /></AdminPage>;
  if (error || !data) return <AdminPage title="Club"><ErrorState error={error} retry={() => mutate()} /></AdminPage>;
  return <ClubReview key={data.verifications[0]?.id ?? "none"} d={data} reload={() => mutate()} />;
}

function ClubReview({ d, reload }: { d: Detail; reload: () => void }) {
  const toast = useToast();
  const c = d.club;
  const v = d.verifications[0] ?? null;
  const [checks, setChecks] = useState<Checks>(v?.checks ?? { identity: false, organization: false, existence: false });
  const [notes, setNotes] = useState(v?.reviewerNotes ?? "");
  const [prompt, setPrompt] = useState<"reject" | "suspend" | "request_info" | "note" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action);
    try {
      await api(`/api/admin/clubs/${c.id}`, { method: "PATCH", body: { action, checks, notes, ...extra } });
      toast.success(action === "checklist" ? "Checklist saved" : "Done");
      setPrompt(null);
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  const allChecked = checks.identity && checks.organization && checks.existence;
  const open = v && (v.status === "pending" || v.status === "under_review" || v.status === "needs_info");
  return (
    <AdminPage title={c.name} subtitle="Club verification" width="lg">
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-5">
          <Card className="p-5">
            <div className="flex flex-wrap items-center gap-2">
              <ClubStatusBadge status={c.status} />
              {c.planActive && <Badge tone="success">Club plan active</Badge>}
              <Link href={`/clubs/${c.slug}`} target="_blank" className="ml-auto inline-flex items-center gap-1 text-caption font-semibold text-accent">Club page <ExternalLink className="size-3.5" /></Link>
            </div>
            {c.statusReason && <p className="mt-3 text-callout text-fg-2"><strong>Reason:</strong> {c.statusReason}</p>}
            <dl className="mt-4 grid gap-x-4 gap-y-3 text-callout sm:grid-cols-2">
              <F k="Organisation" v={`${c.organizationName} (${c.organizationType})`} />
              <F k="Register number" v={c.registrationNumber ?? "—"} />
              <F k="Venue" v={c.venueName} />
              <F k="Official address" v={c.venueAddress} />
              <F k="City" v={`${c.city}, ${c.countryCode}`} />
              <F k="Contact" v={<>{c.contactEmail}{c.contactPhone && <><br />{c.contactPhone}</>}</>} />
              <F k="Website" v={c.website ? <a href={c.website} target="_blank" rel="noreferrer nofollow" className="text-accent">{c.website}</a> : "—"} />
              <F k="Registered" v={fmtDate(c.createdAt)} />
            </dl>
            <p className="mt-4 border-t border-line pt-3 text-callout whitespace-pre-wrap text-fg-2">{c.description}</p>
            <div className="mt-4"><ScheduleView items={c.schedule ?? []} /></div>
          </Card>
          {c.owner && (
            <Card className="p-5">
              <SectionTitle>Owner account</SectionTitle>
              <dl className="grid gap-x-4 gap-y-3 text-callout sm:grid-cols-2">
                <F k="Nickname" v={<Link href={`/admin/users/${c.owner.id}`} className="text-accent">{c.owner.nickname}</Link>} />
                <F k="E-mail" v={`${c.owner.email}${c.owner.emailVerified ? "" : " (unverified)"}`} />
                <F k="Age" v={c.owner.age} />
                <F k="Account since" v={fmtDate(c.owner.createdAt)} />
              </dl>
            </Card>
          )}
          {d.verifications.length > 1 && (
            <Card className="p-5">
              <SectionTitle>Earlier applications</SectionTitle>
              <ul className="space-y-2 text-callout">
                {d.verifications.slice(1).map((x) => <li key={x.id}>{fmtDate(x.createdAt)} · <strong>{x.status}</strong>{x.decisionReason && ` · ${x.decisionReason}`}{x.reviewer && ` · ${x.reviewer}`}</li>)}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-5">
          {v ? (
            <Card className="space-y-4 p-5">
              <div className="flex items-center justify-between"><SectionTitle className="mb-0">Application</SectionTitle><Badge>{v.status}</Badge></div>
              <dl className="grid gap-y-2 text-callout">
                <F k="Applicant's legal name" v={v.ownerLegalName} />
                <F k="Role" v={v.ownerRole} />
                <F k="Phone" v={v.ownerPhone} />
                <F k="Submitted" v={fmtDate(v.createdAt, true)} />
              </dl>
              <div className="space-y-2">
                {v.documentsPurgedAt ? <p className="text-caption text-fg-3">Documents were deleted on {fmtDate(v.documentsPurgedAt)} (retention period ended).</p> : v.documents.map((doc) => (
                  <a key={doc.url} href={doc.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-xl border border-line p-3 text-callout font-semibold hover:bg-surface-2"><FileText className="size-4 text-accent" />{doc.label}<ExternalLink className="ml-auto size-3.5 text-fg-3" /></a>
                ))}
                {v.existenceProofUrl && <a href={v.existenceProofUrl} target="_blank" rel="noreferrer nofollow" className="flex items-center gap-2 rounded-xl border border-line p-3 text-callout font-semibold hover:bg-surface-2"><ExternalLink className="size-4 text-accent" />Public proof link</a>}
                <p className="flex items-center gap-1.5 text-micro text-fg-3"><ShieldAlert className="size-3.5" /> Every document view is logged.</p>
              </div>
              {v.infoRequest && (
                <div className="space-y-2 rounded-2xl border border-line p-3 text-callout">
                  <p><strong>Requested</strong> <span className="text-fg-3">{fmtDate(v.infoRequestedAt, true)}</span></p>
                  <p className="whitespace-pre-wrap text-fg-2">{v.infoRequest}</p>
                  {v.infoResponse ? (
                    <>
                      <p className="border-t border-line pt-2"><strong>Owner&apos;s answer</strong> <span className="text-fg-3">{fmtDate(v.infoRespondedAt, true)}</span></p>
                      <p className="whitespace-pre-wrap text-fg-2">{v.infoResponse}</p>
                    </>
                  ) : <p className="text-caption text-warning">Waiting for the owner&apos;s answer.</p>}
                </div>
              )}
              {open && (
                <>
                  <div className="space-y-2 rounded-2xl bg-surface-2/60 p-3">
                    {([["identity", "Identity matches the applicant (name, age 18+)"], ["organization", "Applicant may act for the organisation"], ["existence", "The club exists at the stated venue"]] as const).map(([k, label]) => (
                      <label key={k} className="flex items-start gap-3 text-callout">
                        <input type="checkbox" className="mt-0.5 size-5 accent-[var(--accent)]" checked={checks[k]} onChange={(e) => setChecks({ ...checks, [k]: e.target.checked })} />
                        {label}
                      </label>
                    ))}
                  </div>
                  <Textarea label="Internal notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} />
                  <div className="flex flex-wrap gap-2">
                    {v.status === "pending" && <Button size="sm" variant="secondary" loading={busy === "start_review"} onClick={() => act("start_review")}>Start review</Button>}
                    <Button size="sm" variant="secondary" loading={busy === "checklist"} onClick={() => act("checklist")}>Save checklist</Button>
                    <Button size="sm" variant="secondary" onClick={() => setPrompt("request_info")}>Request information</Button>
                    <Button size="sm" loading={busy === "approve"} disabled={!allChecked} onClick={() => act("approve")}>Approve</Button>
                    <Button size="sm" variant="danger" onClick={() => setPrompt("reject")}>Reject</Button>
                  </div>
                </>
              )}
              {!open && v.decisionReason && <Notice tone="danger">Decision: {v.decisionReason}</Notice>}
            </Card>
          ) : <Card className="p-5 text-callout text-fg-2">No verification request on file.</Card>}
          <Card className="p-5">
            <SectionTitle>Club status</SectionTitle>
            <div className="flex flex-wrap gap-2">
              {c.status === "verified" && <Button size="sm" variant="danger" onClick={() => setPrompt("suspend")}>Suspend club</Button>}
              {c.status === "suspended" && <Button size="sm" loading={busy === "reinstate"} onClick={() => act("reinstate")}>Reinstate</Button>}
            </div>
            {c.subscription && <p className="mt-3 text-caption text-fg-3">Club plan: {c.subscription.status}{c.subscription.current_period_end && ` · until ${fmtDate(c.subscription.current_period_end)}`}</p>}
          </Card>
          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <SectionTitle className="mb-0">Verification history</SectionTitle>
              <Button size="sm" variant="ghost" onClick={() => setPrompt("note")}>Add note</Button>
            </div>
            <VerificationTimeline items={d.history} />
          </Card>
        </div>
      </div>
      <PromptDialog
        open={!!prompt}
        onClose={() => setPrompt(null)}
        title={{ reject: "Reject application", suspend: "Suspend club", request_info: "Request more information", note: "Internal note" }[prompt ?? "reject"]}
        label={prompt === "note" ? "Only staff can see this note" : prompt === "request_info" ? "What do you need? (the owner sees this)" : "Reason (the owner sees this)"}
        danger={prompt === "reject" || prompt === "suspend"}
        confirmLabel={{ reject: "Reject", suspend: "Suspend", request_info: "Send request", note: "Save note" }[prompt ?? "reject"]}
        onSubmit={(text) => (prompt === "note" ? act("note", { notes: text }) : act(prompt!, { reason: text }))}
      />
    </AdminPage>
  );
}

function F({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><dt className="text-micro text-fg-3">{k}</dt><dd className="font-medium break-words">{v}</dd></div>;
}
