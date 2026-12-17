"use client";
import Link from "next/link";
import { useState } from "react";
import { BadgeCheck, Clock, LoaderCircle, Search, ShieldOff, ShieldX } from "lucide-react";
import { api, ago, date, int, qs, useApi } from "@/lib/client";
import { ActionModal, Badge, Card, Empty, ErrorState, SkeletonRows, Stat, useToast, type Tone } from "@/components/ui";
import { useDebounced } from "@/components/hooks";

type Item = {
  userId: string;
  accountRef: string;
  nickname: string | null;
  displayName: string | null;
  providerStatus: string;
  reviewStatus: string;
  ageBand: string | null;
  provider: string;
  isMinor: boolean;
  guardianOffline: boolean;
  accountStatus: string;
  verifiedAt: string | null;
  expiresAt: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewReason: string | null;
  failureReason: string | null;
};
type Data = { counts: { pending: number; approved: number; rejected: number; revoked: number }; items: Item[] };
type HistoryEvent = { id: string; action: string; reason: string | null; by_member: boolean; created_at: string };
type Decision = "approve" | "reject" | "retry" | "revoke";

const REVIEW_LABEL: Record<string, [string, Tone]> = {
  none: ["Not submitted", "neutral"],
  pending: ["Waiting for review", "warning"],
  approved: ["Approved for offline", "good"],
  rejected: ["Rejected", "critical"],
  retry_requested: ["New attempt requested", "serious"],
  revoked: ["Revoked", "critical"],
};
const AGE: Record<string, string> = { adult: "18+", "16_17": "16–17", under_16: "Under 16" };
const EVENT_LABEL: Record<string, string> = {
  started: "Member started a check",
  provider_verified: "Provider verified identity and age",
  provider_rejected: "Provider could not verify",
  approved: "Approved for offline activities",
  rejected: "Rejected",
  retry_requested: "New attempt requested",
  revoked: "Approval revoked",
  expired: "Expired",
};
const DECISION: Record<Decision, { title: string; label: string; text: string; tone: "primary" | "danger" }> = {
  approve: { title: "Approve for offline activities", label: "Approve", tone: "primary", text: "The member can join and organise offline activities that match their age group. Members under 18 still need a guardian's consent for offline activities." },
  reject: { title: "Reject verification", label: "Reject", tone: "danger", text: "Offline activities stay locked. The member sees your reason and can try again." },
  retry: { title: "Ask for a new attempt", label: "Request new attempt", tone: "primary", text: "The member is asked to verify again with the provider. They see your reason." },
  revoke: { title: "Revoke approval", label: "Revoke", tone: "danger", text: "Offline activities lock immediately. The member sees your reason and can appeal." },
};

export function VerificationView() {
  const [view, setView] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const [q, setQ] = useState("");
  const dq = useDebounced(q.trim());
  const { data, error, mutate, isValidating } = useApi<Data>(`/api/verification${qs({ view, q: dq })}`);
  const [open, setOpen] = useState<string | null>(null);
  const [decide, setDecide] = useState<{ item: Item; decision: Decision } | null>(null);
  const toast = useToast();
  const c = data?.counts;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="grid grid-4">
        <Stat label="Waiting for review" icon={<Clock />} value={c ? int(c.pending) : "…"} foot="Provider verified, not decided yet" />
        <Stat label="Approved for offline" icon={<BadgeCheck />} value={c ? int(c.approved) : "…"} foot="Currently valid" />
        <Stat label="Rejected" icon={<ShieldX />} value={c ? int(c.rejected) : "…"} foot="By provider or owner" />
        <Stat label="Revoked" icon={<ShieldOff />} value={c ? int(c.revoked) : "…"} foot="Approval taken back" />
      </div>

      <Card>
        <p className="faint" style={{ margin: 0 }}>
          TOGETHER never receives document images, document numbers or biometric data. This list shows only the provider&apos;s result, the member&apos;s age group and the review history. Online communities and teams never need verification; offline activities do, for organisers and attendees.
        </p>
      </Card>

      <Card pad={false}>
        <div className="tabs" role="tablist" style={{ padding: "0 20px" }}>
          {(
            [
              ["pending", "Pending review"],
              ["approved", "Approved"],
              ["rejected", "Rejected & revoked"],
              ["all", "All"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} data-testid={`tab-${k}`}>
              {l}
            </button>
          ))}
        </div>
        <div className="filters" style={{ padding: "16px 20px" }}>
          <label className="search">
            <Search size={15} aria-hidden />
            <input className="input" type="search" placeholder="Username or account ID" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} />
          </label>
          {isValidating && <LoaderCircle size={16} className="icon-loading" aria-label="Loading" />}
        </div>

        {error && !data ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : !data ? (
          <SkeletonRows rows={6} />
        ) : !data.items.length ? (
          <Empty icon={<BadgeCheck size={28} />} title={view === "pending" ? "Nothing waiting for review" : "No verifications here"} text={view === "pending" ? "When a provider verifies a member, they appear here for your decision." : undefined} />
        ) : (
          <ul className="feed" style={{ padding: "0 20px 10px" }} data-testid="verification-list">
            {data.items.map((v) => {
              const [label, tone] = REVIEW_LABEL[v.reviewStatus] ?? [v.reviewStatus, "neutral" as Tone];
              return (
                <li key={v.userId} style={{ alignItems: "flex-start" }}>
                  <div className="body" style={{ flex: 1 }}>
                    <b>
                      <Link href={`/users/${v.userId}`}>{v.displayName ?? v.nickname ?? "Member"}</Link>{" "}
                      <span className="faint" style={{ fontWeight: 400 }}>
                        @{v.nickname ?? "?"} · ref {v.accountRef} · account {v.accountStatus}
                      </span>
                    </b>
                    <p className="faint">
                      Provider: {v.provider} · result {v.providerStatus}
                      {v.ageBand ? ` · age group ${AGE[v.ageBand] ?? v.ageBand}` : ""}
                      {v.isMinor ? ` · under 18, guardian offline consent ${v.guardianOffline ? "given" : "missing"}` : ""}
                    </p>
                    <p className="faint">
                      Submitted {v.submittedAt ? date(v.submittedAt, true) : "—"}
                      {v.expiresAt ? ` · valid until ${date(v.expiresAt)}` : ""}
                      {v.reviewedAt ? ` · decided ${ago(v.reviewedAt)}` : ""}
                    </p>
                    {v.reviewReason && <p>Reason: {v.reviewReason}</p>}
                    {v.failureReason && <p className="faint">Provider: {v.failureReason}</p>}
                    <div className="row" style={{ marginTop: 8, flexWrap: "wrap" }}>
                      {v.reviewStatus === "pending" && v.providerStatus === "verified" && (
                        <>
                          <button className="btn sm primary" onClick={() => setDecide({ item: v, decision: "approve" })} data-testid="verification-approve">Approve</button>
                          <button className="btn sm" onClick={() => setDecide({ item: v, decision: "retry" })} data-testid="verification-retry">Request new attempt</button>
                          <button className="btn sm danger" onClick={() => setDecide({ item: v, decision: "reject" })} data-testid="verification-reject">Reject</button>
                        </>
                      )}
                      {v.reviewStatus === "approved" && (
                        <button className="btn sm danger" onClick={() => setDecide({ item: v, decision: "revoke" })} data-testid="verification-revoke">Revoke</button>
                      )}
                      <button className="btn sm ghost" onClick={() => setOpen(open === v.userId ? null : v.userId)} aria-expanded={open === v.userId}>
                        {open === v.userId ? "Hide history" : "History"}
                      </button>
                    </div>
                    {open === v.userId && <History userId={v.userId} />}
                  </div>
                  <div className="stack" style={{ alignItems: "flex-end", gap: 6 }}>
                    <Badge tone={tone}>{label}</Badge>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <ActionModal
        open={!!decide}
        onClose={() => setDecide(null)}
        title={decide ? DECISION[decide.decision].title : ""}
        description={decide ? DECISION[decide.decision].text : undefined}
        reasonLabel="Reason (the member sees it; saved in the audit log)"
        confirmLabel={decide ? DECISION[decide.decision].label : ""}
        tone={decide ? DECISION[decide.decision].tone : "primary"}
        testId="verification-modal"
        onSubmit={async ({ reason }) => {
          await api(`/api/verification/${decide!.item.userId}`, { body: { decision: decide!.decision, reason } });
          toast("good", "Decision saved.");
          await mutate();
        }}
      />
    </div>
  );
}

function History({ userId }: { userId: string }) {
  const { data, error } = useApi<{ events: HistoryEvent[] }>(`/api/verification/${userId}`);
  if (error) return <p className="faint">Couldn&apos;t load the history.</p>;
  if (!data) return <p className="faint">Loading…</p>;
  if (!data.events.length) return <p className="faint">No history yet.</p>;
  return (
    <ol className="stack" style={{ gap: 4, marginTop: 8, paddingLeft: 18 }}>
      {data.events.map((e) => (
        <li key={e.id} className="faint">
          {date(e.created_at, true)}: {EVENT_LABEL[e.action] ?? e.action}
          {e.by_member ? " (member)" : ""}
          {e.reason ? `: ${e.reason}` : ""}
        </li>
      ))}
    </ol>
  );
}
