"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import { AlertTriangle, BadgeCheck, Ban, CheckCircle2, ChevronRight, Clock, Download, Eye, Flag, Lock, Mail, MessageCircle, Monitor, Scale, ShieldCheck, UserX } from "lucide-react";
import { PageBody, PageHeader } from "@/components/shell";
import { Badge, Button, Card, ErrorState, Notice, SectionTitle, Skeleton } from "@/components/ui/core";
import { useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { PRIVACY_OPTIONS, REPORT_REASONS, type ReportReason } from "@/lib/constants";
import { dateTime, plural, timeAgo } from "@/lib/format";

type Action = { id: string; kind: "warning" | "restriction" | "review"; scope: string; category: string; explanation: string; source: "automatic" | "moderator"; startsAt: string; endsAt: string | null; status: "active" | "lifted" | "overturned"; createdAt: string };
type Decision = { id: string; action: "blocked" | "notice"; confidence: number; signals: string[]; explanation: string; disputedAt: string | null; outcome: "confirmed" | "false_positive" | null; createdAt: string };
type Appeal = { id: string; targetType: AppealTarget; targetId: string | null; message: string; status: "open" | "upheld" | "overturned" | "withdrawn"; resolution: string | null; createdAt: string; handledAt: string | null };
type FiledReport = { id: string; targetType: string; reason: string; status: string; createdAt: string; handledAt: string | null };
type Verification = { available: boolean; providerName: string | null; status: "unverified" | "pending" | "verified" | "rejected" | "expired"; ageBand: string | null; verifiedAt: string | null; expiresAt: string | null; failureReason: string | null; message: string | null;
  offline: "NOT_VERIFIED" | "PENDING" | "PROVIDER_VERIFIED" | "ADMIN_REVIEW" | "APPROVED_FOR_OFFLINE" | "REJECTED" | "EXPIRED" | "REVOKED";
  approvedForOffline: boolean; reviewReason: string | null; canStart: boolean };
type AppealTarget = "safety_action" | "contact_filter" | "account" | "content";
type SafetyData = {
  account: { status: string; suspendedUntil: string | null; emailVerified: boolean; isMinor: boolean };
  restriction: { scope: string; endsAt: string | null } | null;
  verification: Verification;
  blockedCount: number;
  actions: Action[];
  decisions: Decision[];
  appeals: Appeal[];
  reports: FiledReport[];
};
type Privacy = { invisible: boolean; messages_from: keyof typeof PRIVACY_OPTIONS.messages_from; profile_visibility: keyof typeof PRIVACY_OPTIONS.profile_visibility; friend_requests_from: keyof typeof PRIVACY_OPTIONS.friend_requests_from };

const SCOPE: Record<string, string> = {
  messaging: "Sending messages",
  restricted_chats: "Messages to people you don't know yet",
  posting: "Posting",
  account: "Your account",
};
const CATEGORY: Record<string, string> = {
  contact_sharing: "Sharing contact details",
  threat: "Threats",
  harassment: "Harassment",
  self_harm_incitement: "Encouraging self-harm",
  scam: "Scam",
  phishing: "Phishing",
  impersonation: "Impersonation",
  grooming: "Child-safety risk",
  spam: "Spam",
  community_guidelines: "Community Guidelines",
};
const APPEAL_STATUS: Record<Appeal["status"], { label: string; tone: "neutral" | "accent" | "success" | "danger" | "warning" }> = {
  open: { label: "Waiting for review", tone: "accent" },
  upheld: { label: "Decision kept", tone: "neutral" },
  overturned: { label: "Decision reversed", tone: "success" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};
const REPORT_STATUS: Record<string, string> = { open: "Received", reviewing: "Being reviewed", resolved: "Action taken", dismissed: "No violation found" };

export function SafetyView() {
  const { data, error, isLoading, mutate } = useSWR<SafetyData>("/api/safety");
  return (
    <>
      <PageHeader width="md" title="Trust & Safety" subtitle="Your standing, decisions about your account, and the controls that keep you safe." back="/settings" />
      <PageBody width="md" className="space-y-5">
        {error ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : isLoading || !data ? (
          <>
            <Skeleton className="h-36 rounded-card" />
            <Skeleton className="h-64 rounded-card" />
          </>
        ) : (
          <>
            <Standing data={data} onChange={() => mutate()} />
            <PrivacyReview data={data} />
            <VerificationCard v={data.verification} onChange={() => mutate()} />
            <Decisions data={data} onChange={() => mutate()} />
            <Appeals appeals={data.appeals} onChange={() => mutate()} />
            <Reports reports={data.reports} />
            <HowItWorks />
          </>
        )}
      </PageBody>
    </>
  );
}

/* ---------- standing ---------- */

function Standing({ data, onChange }: { data: SafetyData; onChange: () => void }) {
  const suspended = data.account.status === "suspended";
  const openAccountAppeal = data.appeals.some((a) => a.targetType === "account" && a.status === "open");
  const [now] = useState(() => Date.now());
  const activeWarnings = data.actions.filter((a) => a.kind === "warning" && a.status === "active" && now - Date.parse(a.createdAt) < 7 * 86400_000).length;
  const state = suspended ? "suspended" : data.restriction ? "restricted" : activeWarnings ? "warned" : "good";
  const look = {
    good: { icon: <ShieldCheck />, title: "Your account is in good standing", tone: "text-success bg-success-soft" },
    warned: { icon: <AlertTriangle />, title: `You have ${plural(activeWarnings, "recent warning")}`, tone: "text-warning bg-warning-soft" },
    restricted: { icon: <Clock />, title: "Some features are paused for now", tone: "text-warning bg-warning-soft" },
    suspended: { icon: <UserX />, title: "Your account is suspended", tone: "text-danger bg-danger-soft" },
  }[state];
  return (
    <Card>
      <div className="flex items-start gap-4">
        <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-2xl [&_svg]:size-6", look.tone)}>{look.icon}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-title-3 font-semibold">{look.title}</h2>
          <p className="mt-1 text-callout text-fg-2">
            {state === "good" && "No warnings or restrictions. Thanks for keeping TOGETHER friendly."}
            {state === "warned" && "Warnings expire after 7 days. Repeated problems can pause messaging for a short time."}
            {state === "restricted" && (
              <>
                {SCOPE[data.restriction!.scope] ?? data.restriction!.scope} is paused
                {data.restriction!.endsAt ? <> until <strong className="text-fg">{dateTime(data.restriction!.endsAt)}</strong></> : null}. Everything else works as usual.
              </>
            )}
            {state === "suspended" && (
              <>
                {data.account.suspendedUntil ? <>Until <strong className="text-fg">{dateTime(data.account.suspendedUntil)}</strong>. </> : null}
                You can still read this page and ask for a review.
              </>
            )}
          </p>
          {suspended && !openAccountAppeal && (
            <div className="mt-3">
              <AppealButton target="account" label="Ask for a review of the suspension" onDone={onChange} />
            </div>
          )}
          {suspended && openAccountAppeal && <p className="mt-2 text-caption font-medium text-accent">Your review request is open. We&apos;ll notify you.</p>}
        </div>
      </div>
    </Card>
  );
}

/* ---------- privacy and security review ---------- */

function PrivacyReview({ data }: { data: SafetyData }) {
  const me = useUser();
  const sessions = useSWR<{ items: { id: string; current: boolean }[] }>("/api/account/sessions");
  const privacy = useSWR<{ settings: Privacy }>("/api/settings/privacy");
  const p = privacy.data?.settings;
  const devices = sessions.data?.items.length;
  const rows: { icon: ReactNode; label: string; value: ReactNode; ok: boolean | null; href: string }[] = [
    { icon: <Mail />, label: "E-mail address", value: data.account.emailVerified ? "Confirmed" : "Not confirmed yet", ok: data.account.emailVerified, href: "/settings?tab=account" },
    { icon: <Monitor />, label: "Signed-in devices", value: devices === undefined ? "…" : `${devices} active`, ok: devices === undefined ? null : devices <= 3, href: "/settings?tab=sessions" },
    { icon: <MessageCircle />, label: "Direct messages from", value: p ? PRIVACY_OPTIONS.messages_from[p.messages_from] : "…", ok: p ? true : null, href: "/settings?tab=privacy" },
    { icon: <Eye />, label: "Profile visible to", value: p ? PRIVACY_OPTIONS.profile_visibility[p.profile_visibility] : "…", ok: p ? (me.isMinor ? p.profile_visibility !== "everyone" : true) : null, href: "/settings?tab=privacy" },
    { icon: <Ban />, label: "Blocked people", value: data.blockedCount ? `${data.blockedCount}` : "None", ok: true, href: "/settings?tab=blocked" },
    { icon: <Download />, label: "Your data", value: "Export or delete", ok: true, href: "/settings?tab=data" },
  ];
  return (
    <Card>
      <SectionTitle>Privacy & security check</SectionTitle>
      <p className="-mt-1 mb-3 text-caption text-fg-3">Your exact location, address, school and contact details are never shown to other members.</p>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.label}>
            <Link href={r.href} className="group -mx-2 flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-surface-2/60 focus-visible:bg-surface-2/60">
              <span className="text-fg-3 [&_svg]:size-[18px]" aria-hidden>{r.icon}</span>
              <span className="flex-1 text-callout">{r.label}</span>
              <span className={cn("text-callout", r.ok === false ? "font-semibold text-warning" : "text-fg-2")}>{r.value}</span>
              <ChevronRight className="size-4 text-fg-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {me.isMinor && p?.profile_visibility === "everyone" && (
        <Notice tone="warning" icon={<Lock />} className="mt-3">We recommend showing your profile to friends only.</Notice>
      )}
    </Card>
  );
}

/* ---------- verification ---------- */

function VerificationCard({ v, onChange }: { v: Verification; onChange: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const r = await api<{ url: string }>("/api/verification", { method: "POST" });
      window.location.assign(r.url);
    } catch (e) {
      toast.error(e);
      onChange();
      setBusy(false);
    }
  };
  const label = {
    NOT_VERIFIED: "Not verified", PENDING: "Check in progress", PROVIDER_VERIFIED: "Waiting for review", ADMIN_REVIEW: "Waiting for review",
    APPROVED_FOR_OFFLINE: "Approved for offline activities", REJECTED: "Not approved", EXPIRED: "Expired", REVOKED: "Revoked",
  }[v.offline];
  const ok = v.approvedForOffline;
  const tone = ok ? "success" : v.offline === "REJECTED" || v.offline === "REVOKED" ? "danger" : v.offline === "ADMIN_REVIEW" || v.offline === "PROVIDER_VERIFIED" ? "warning" : "neutral";
  return (
    <Card>
      <div className="flex items-start gap-4">
        <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-2xl [&_svg]:size-6", ok ? "bg-success-soft text-success" : "bg-accent-soft text-accent")}>
          <BadgeCheck />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-title-3 font-semibold">Verified participant</h2>
            {(v.available || ok) && <Badge tone={tone}>{label}</Badge>}
          </div>
          <p className="mt-1 text-callout text-fg-2">
            Online communities and teams never need this. Offline activities and events do, for organisers and attendees. An external provider checks your identity and age, then the TOGETHER team approves you. We only store the result, your age group and the review decision: never a copy of your ID, document numbers or face data.
          </p>
          {ok ? (
            <p className="mt-2 text-caption text-fg-3">Approved {v.verifiedAt ? timeAgo(v.verifiedAt) : ""}{v.expiresAt ? `, valid until ${dateTime(v.expiresAt)}` : ""}.</p>
          ) : !v.available ? (
            <Notice tone="warning" icon={<AlertTriangle />} className="mt-3">{v.message ?? "Identity verification isn't available yet."}</Notice>
          ) : (
            <div className="mt-3 space-y-2">
              {(v.offline === "ADMIN_REVIEW" || v.offline === "PROVIDER_VERIFIED") && <p className="text-caption text-fg-3">The provider confirmed your identity. The TOGETHER team reviews it before offline activities unlock.</p>}
              {v.offline === "PENDING" && <p className="text-caption text-fg-3">You started verification. If you didn&apos;t finish, you can continue.</p>}
              {v.offline === "REJECTED" && (v.reviewReason || v.failureReason) && <p className="text-caption text-danger">{v.reviewReason ?? v.failureReason}</p>}
              {v.offline === "REVOKED" && <p className="text-caption text-danger">{v.reviewReason ?? "Your approval was revoked."} You can appeal below.</p>}
              {v.offline === "NOT_VERIFIED" && v.reviewReason && <p className="text-caption text-fg-2">Our team asked you to verify again: {v.reviewReason}</p>}
              {(v.canStart || v.offline === "PENDING") && (
                <Button size="sm" loading={busy} onClick={start}>{v.offline === "PENDING" ? "Continue verification" : "Verify with " + (v.providerName ?? "our partner")}</Button>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ---------- decisions ---------- */

function Decisions({ data, onChange }: { data: SafetyData; onChange: () => void }) {
  const appealed = new Set(data.appeals.filter((a) => a.status === "open" || a.status === "overturned").map((a) => a.targetId));
  const actions = data.actions;
  const decisions = data.decisions.filter((d) => d.action === "blocked");
  if (!actions.length && !decisions.length) {
    return (
      <Card>
        <SectionTitle>Decisions about your account</SectionTitle>
        <p className="flex items-center gap-2 text-callout text-fg-2"><CheckCircle2 className="size-4 text-success" /> Nothing here. No messages were held back and there are no warnings.</p>
      </Card>
    );
  }
  return (
    <Card>
      <SectionTitle>Decisions about your account</SectionTitle>
      <ul className="space-y-3">
        {actions.map((a) => (
          <li key={a.id} className="rounded-2xl bg-surface-2/60 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={a.kind === "warning" ? "warning" : a.kind === "restriction" ? "danger" : "accent"}>{a.kind === "warning" ? "Warning" : a.kind === "restriction" ? "Temporary restriction" : "Sent to human review"}</Badge>
              <span className="text-caption text-fg-3">{CATEGORY[a.category] ?? a.category} · {timeAgo(a.createdAt)} · {a.source === "automatic" ? "automatic check" : "our team"}</span>
              {a.status !== "active" && <Badge>{a.status === "overturned" ? "Reversed" : "Lifted"}</Badge>}
            </div>
            <p className="mt-1.5 text-callout text-fg-2">{a.explanation}</p>
            {a.kind === "restriction" && a.endsAt && a.status === "active" && <p className="mt-1 text-caption text-fg-3">{SCOPE[a.scope] ?? a.scope} paused until {dateTime(a.endsAt)}.</p>}
            {a.status === "active" && !appealed.has(a.id) && (
              <div className="mt-2"><AppealButton target="safety_action" targetId={a.id} label="I think this is wrong" onDone={onChange} /></div>
            )}
            {appealed.has(a.id) && <p className="mt-2 text-caption font-medium text-accent">Review requested</p>}
          </li>
        ))}
        {decisions.map((d) => (
          <li key={d.id} className="rounded-2xl bg-surface-2/60 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="warning">Message held back</Badge>
              <span className="text-caption text-fg-3">{timeAgo(d.createdAt)} · confidence {Math.round(d.confidence * 100)}%</span>
              {d.outcome === "false_positive" && <Badge tone="success">Our mistake</Badge>}
              {d.outcome === "confirmed" && <Badge>Decision kept</Badge>}
            </div>
            <p className="mt-1.5 text-callout text-fg-2">{d.explanation}</p>
            {!d.disputedAt && !d.outcome && (
              <div className="mt-2"><AppealButton target="contact_filter" targetId={d.id} label="This was wrong" onDone={onChange} /></div>
            )}
            {d.disputedAt && !d.outcome && <p className="mt-2 text-caption font-medium text-accent">Review requested</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function AppealButton({ target, targetId, label, onDone }: { target: AppealTarget; targetId?: string; label: string; onDone: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const id = `appeal-${target}-${targetId ?? "account"}`;
  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Scale /> {label}</Button>;
  const submit = async () => {
    setBusy(true);
    try {
      await api("/api/safety/appeals", { body: { targetType: target, targetId, message: why.trim() } });
      toast.success("Sent. A person on our team will look at it.");
      setOpen(false);
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-caption font-medium">Tell us what happened</label>
      <textarea
        id={id}
        value={why}
        onChange={(e) => setWhy(e.target.value)}
        rows={3}
        maxLength={1500}
        className="w-full resize-none rounded-[12px] bg-surface px-3 py-2 text-callout shadow-[inset_0_0_0_1px_var(--line-strong)] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--accent)]"
        placeholder="At least 10 characters"
      />
      <div className="flex gap-2">
        <Button size="sm" loading={busy} disabled={why.trim().length < 10} onClick={submit}>Send for review</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  );
}

/* ---------- appeals and reports ---------- */

function Appeals({ appeals, onChange }: { appeals: Appeal[]; onChange: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  if (!appeals.length) return null;
  const withdraw = async (id: string) => {
    setBusy(id);
    try {
      await api(`/api/safety/appeals/${id}`, { method: "DELETE" });
      onChange();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card>
      <SectionTitle>Your review requests</SectionTitle>
      <ul className="divide-y divide-line">
        {appeals.map((a) => (
          <li key={a.id} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={APPEAL_STATUS[a.status].tone}>{APPEAL_STATUS[a.status].label}</Badge>
              <span className="text-caption text-fg-3">{timeAgo(a.createdAt)}</span>
            </div>
            <p className="mt-1 line-clamp-2 text-callout text-fg-2">{a.message}</p>
            {a.resolution && <p className="mt-1 text-callout"><span className="font-semibold">Our answer:</span> {a.resolution}</p>}
            {a.status === "open" && (
              <Button size="sm" variant="ghost" className="mt-1 -ml-3" loading={busy === a.id} onClick={() => withdraw(a.id)}>Withdraw</Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Reports({ reports }: { reports: FiledReport[] }) {
  return (
    <Card>
      <SectionTitle>Reports you made</SectionTitle>
      {!reports.length ? (
        <p className="flex items-center gap-2 text-callout text-fg-2"><Flag className="size-4 text-fg-3" /> You haven&apos;t reported anything. Use the ⋯ menu on any profile, post, message, club, community or event.</p>
      ) : (
        <ul className="divide-y divide-line">
          {reports.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2.5">
              <span className="flex-1 text-callout">{REPORT_REASONS[r.reason as ReportReason] ?? r.reason} <span className="text-fg-3">· {r.targetType}</span></span>
              <span className="text-caption text-fg-3">{timeAgo(r.createdAt)}</span>
              <Badge tone={r.status === "resolved" ? "success" : r.status === "dismissed" ? "neutral" : "accent"}>{REPORT_STATUS[r.status] ?? r.status}</Badge>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-caption text-fg-3">The person you report is never told who reported them.</p>
    </Card>
  );
}

function HowItWorks() {
  const steps = [
    ["Explain", "An automatic check holds back a message that looks unsafe and tells you why. Your text stays with you."],
    ["Warn", "Repeated problems lead to a warning that expires after 7 days."],
    ["Pause", "If it continues, messaging to new contacts is paused for up to 24 hours."],
    ["Review", "After that, a person on our team looks at it. Automatic checks never ban anyone."],
    ["Appeal", "You can ask for a review of any decision on this page."],
  ];
  return (
    <Card>
      <SectionTitle>How we keep things fair</SectionTitle>
      <ol className="space-y-3">
        {steps.map(([t, d], i) => (
          <li key={t} className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-micro font-semibold text-accent">{i + 1}</span>
            <p className="text-callout text-fg-2"><strong className="font-semibold text-fg">{t}.</strong> {d}</p>
          </li>
        ))}
      </ol>
    </Card>
  );
}
