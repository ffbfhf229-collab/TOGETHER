"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { LoaderCircle, Ban, CalendarClock, Gavel, MessageSquare, Search, ShieldCheck, UserX } from "lucide-react";
import { api, ago, date, int, qs, until, useApi } from "@/lib/client";
import type { Moderation } from "@/lib/types";
import { ActionModal, Badge, Card, Empty, ErrorState, SkeletonRows, Stat, UserStatus, useToast, type Tone } from "@/components/ui";
import { useDebounced } from "@/components/hooks";

type BanRow = { id: string; username: string | null; email: string; status: string; status_reason: string | null; suspended_until: string | null; since: string | null; open_appeals: number };
type HistoryRow = { id: string; user_id: string; username: string | null; kind: string; reason: string; expires_at: string | null; created_at: string };
type AppealRow = { id: string; user_id: string; username: string | null; target_type: string; status: string; message: string; quoted_text: string | null; resolution: string | null; created_at: string; handled_at: string | null; user_status: string; status_reason: string | null };

const KIND_TONE: Record<string, Tone> = { ban: "critical", suspension: "warning", warning: "serious", unban: "good", note: "neutral", appeal_upheld: "neutral", appeal_overturned: "good" };
const APPEAL_TONE: Record<string, Tone> = { open: "warning", upheld: "neutral", overturned: "good", withdrawn: "neutral" };

export function ModerationView() {
  const search = useSearchParams();
  const initial = search.get("view");
  const [view, setView] = useState<"bans" | "history" | "appeals" | "reports">(initial === "reports" || initial === "appeals" ? initial : "bans");
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [kind, setKind] = useState("all");
  const [reportStatus, setReportStatus] = useState("open");
  const [reportDecision, setReportDecision] = useState<{ id: string; action: "review" | "resolve" | "dismiss" } | null>(null);
  const [appealStatus, setAppealStatus] = useState("open");
  const dq = useDebounced(q.trim());
  const { data, error, mutate, isValidating } = useApi<Moderation>(`/api/moderation${qs({ view, q: dq, type, kind, appealStatus, reportStatus })}`);
  const [lift, setLift] = useState<BanRow | null>(null);
  const [decide, setDecide] = useState<{ appeal: AppealRow; decision: "upheld" | "overturned" } | null>(null);
  const toast = useToast();
  const c = data && "counts" in data ? data.counts : null;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="grid grid-4">
        <Stat label="Banned" icon={<Ban />} value={c ? int(c.banned) : "…"} foot="Permanent" />
        <Stat label="Suspended" icon={<UserX />} value={c ? int(c.suspended) : "…"} foot={c ? `${int(c.expiring_week)} end within 7 days` : undefined} />
        <Stat label="Open appeals" icon={<MessageSquare />} value={c ? int(c.open_appeals) : "…"} foot="Waiting for a decision" />
        <Stat label="Owner actions · 30 days" icon={<Gavel />} value={c ? int(c.actions_30d) : "…"} foot="Warnings, suspensions, bans, notes" />
      </div>

      <Card pad={false}>
        <div className="tabs" role="tablist" style={{ padding: "0 20px" }}>
          {(
            [
              ["bans", "Current bans & suspensions"],
              ["history", "History"],
              ["appeals", "Appeals"],
              ["reports", "Reports"],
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
            <input className="input" type="search" placeholder={view === "bans" ? "Username, e-mail or ID" : view === "history" ? "Username, ID or reason" : "Username, ID or message"} aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={200} />
          </label>
          {view === "reports" && <select className="select" aria-label="Report status" value={reportStatus} onChange={e => setReportStatus(e.target.value)}>{["open", "reviewing", "resolved", "dismissed", "all"].map(status => <option key={status} value={status}>{status}</option>)}</select>}
          {view === "bans" && (
            <select className="select" aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="all">Bans and suspensions</option>
              <option value="permanent">Permanent bans</option>
              <option value="temporary">Temporary suspensions</option>
            </select>
          )}
          {view === "history" && (
            <select className="select" aria-label="Action" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="all">All actions</option>
              <option value="warning">Warnings</option>
              <option value="suspension">Suspensions</option>
              <option value="ban">Bans</option>
              <option value="unban">Unbans</option>
              <option value="note">Notes</option>
              <option value="appeal_upheld">Appeals upheld</option>
              <option value="appeal_overturned">Appeals overturned</option>
            </select>
          )}
          {view === "appeals" && (
            <select className="select" aria-label="Appeal status" value={appealStatus} onChange={(e) => setAppealStatus(e.target.value)}>
              <option value="open">Open</option>
              <option value="upheld">Upheld</option>
              <option value="overturned">Overturned</option>
              <option value="withdrawn">Withdrawn</option>
              <option value="all">All</option>
            </select>
          )}
          {isValidating && <LoaderCircle size={16} className="icon-loading" aria-label="Loading" />}
        </div>

        {error && !data ? (
          <ErrorState error={error} retry={() => mutate()} />
        ) : !data ? (
          <SkeletonRows rows={8} />
        ) : view === "reports" ? (
          <Reports data={data} onDecide={(id, action) => setReportDecision({ id, action })} />
        ) : view === "bans" ? (
          <Bans rows={("bans" in data ? data.bans : []) as unknown as BanRow[]} onLift={setLift} />
        ) : view === "history" ? (
          <History rows={("history" in data ? data.history : []) as unknown as HistoryRow[]} />
        ) : (
          <Appeals rows={("appeals" in data ? data.appeals : []) as unknown as AppealRow[]} onDecide={(appeal, decision) => setDecide({ appeal, decision })} />
        )}
      </Card>

      <ActionModal open={!!reportDecision} onClose={() => setReportDecision(null)} title="Review report" description="Review the reported content and any member action before resolving. Closing also closes open reports about the same target and notifies reporters. The decision stays in both audit logs." confirmLabel={reportDecision?.action === "review" ? "Mark reviewing" : reportDecision?.action === "dismiss" ? "Dismiss report" : "Resolve report"} onSubmit={async ({ reason }) => { await api(`/api/moderation/reports/${reportDecision!.id}`, { body: { action: reportDecision!.action, reason } }); toast("good", "Report updated."); await mutate(); }} />
      <ActionModal
        open={!!lift}
        onClose={() => setLift(null)}
        title={lift?.status === "banned" ? `Unban ${lift?.username ?? "member"}` : `Lift suspension of ${lift?.username ?? "member"}`}
        description="The account becomes active again. The ban or suspension stays in the history."
        confirmLabel={lift?.status === "banned" ? "Unban" : "Lift suspension"}
        onSubmit={async ({ reason }) => {
          await api(`/api/users/${lift!.id}/actions`, { body: { action: "unban", reason } });
          toast("good", "Account restored.");
          await mutate();
        }}
      />
      <ActionModal
        open={!!decide}
        onClose={() => setDecide(null)}
        title={decide?.decision === "overturned" ? "Overturn the decision" : "Uphold the decision"}
        description={
          decide?.decision === "overturned"
            ? decide.appeal.target_type === "account"
              ? "The account is restored. The member sees your explanation."
              : "The action is reversed. The member sees your explanation."
            : "The original decision stays in place. The member sees your explanation."
        }
        reasonLabel="Explanation for the member (saved in the audit log)"
        confirmLabel={decide?.decision === "overturned" ? "Overturn" : "Uphold"}
        tone={decide?.decision === "overturned" ? "primary" : "danger"}
        onSubmit={async ({ reason }) => {
          await api(`/api/moderation/appeals/${decide!.appeal.id}`, { body: { decision: decide!.decision, resolution: reason } });
          toast("good", decide!.decision === "overturned" ? "Appeal accepted, decision overturned." : "Appeal rejected, decision upheld.");
          await mutate();
        }}
      />
    </div>
  );
}

function Bans({ rows, onLift }: { rows: BanRow[]; onLift: (r: BanRow) => void }) {
  if (!rows.length) return <Empty icon={<ShieldCheck size={28} />} title="Nobody is banned or suspended" />;
  return (
    <div className="table-wrap">
      <table className="table" data-testid="bans-table">
        <thead>
          <tr>
            <th>Member</th>
            <th>Status</th>
            <th>Reason</th>
            <th>Since</th>
            <th>Ends</th>
            <th>Appeals</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <Link href={`/users/${r.id}`}>{r.username ?? r.email}</Link>
                <div className="faint" style={{ fontSize: 12 }}>{r.email}</div>
              </td>
              <td>
                <UserStatus status={r.status} />
              </td>
              <td className="muted" style={{ maxWidth: 280 }}>{r.status_reason ?? "—"}</td>
              <td className="muted">{r.since ? date(r.since) : "—"}</td>
              <td className="muted">
                {r.status === "banned" ? (
                  "Never (permanent)"
                ) : r.suspended_until ? (
                  <span title={date(r.suspended_until, true)}>
                    <CalendarClock size={13} style={{ verticalAlign: -2 }} /> {date(r.suspended_until)} · {until(r.suspended_until)}
                  </span>
                ) : (
                  "Until lifted"
                )}
              </td>
              <td>{r.open_appeals ? <Badge tone="warning">{r.open_appeals} open</Badge> : <span className="faint">—</span>}</td>
              <td className="num">
                <button className="btn sm" onClick={() => onLift(r)}>
                  {r.status === "banned" ? "Unban" : "Lift"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function History({ rows }: { rows: HistoryRow[] }) {
  if (!rows.length) return <Empty title="No moderation history" text="Every action is recorded here and can never be deleted." />;
  return (
    <div className="table-wrap">
      <table className="table" data-testid="history-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Member</th>
            <th>Action</th>
            <th>Reason</th>
            <th>Until</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="muted" title={date(r.created_at, true)}>
                {ago(r.created_at)}
              </td>
              <td>
                <Link href={`/users/${r.user_id}`}>{r.username ?? r.user_id.slice(0, 8)}</Link>
              </td>
              <td>
                <Badge tone={KIND_TONE[r.kind] ?? "neutral"}>{r.kind.replace(/_/g, " ")}</Badge>
              </td>
              <td className="muted" style={{ maxWidth: 420 }}>{r.reason}</td>
              <td className="muted">{r.expires_at ? date(r.expires_at, true) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Appeals({ rows, onDecide }: { rows: AppealRow[]; onDecide: (a: AppealRow, d: "upheld" | "overturned") => void }) {
  if (!rows.length) return <Empty icon={<MessageSquare size={28} />} title="No appeals here" />;
  return (
    <ul className="feed" style={{ padding: "0 20px 10px" }} data-testid="appeals-list">
      {rows.map((a) => (
        <li key={a.id} style={{ alignItems: "flex-start" }}>
          <div className="body" style={{ flex: 1 }}>
            <b>
              <Link href={`/users/${a.user_id}`}>{a.username ?? "Member"}</Link>{" "}
              <span className="faint" style={{ fontWeight: 400 }}>
                appeals a {a.target_type.replace(/_/g, " ")} decision · account {a.user_status}
              </span>
            </b>
            <p style={{ whiteSpace: "pre-wrap", color: "var(--text)" }}>{a.message}</p>
            {a.quoted_text && <p className="faint">Quoted: “{a.quoted_text}”</p>}
            {a.resolution && <p>Decision: {a.resolution}</p>}
            {a.status === "open" ? (
              <div className="row" style={{ marginTop: 8 }}>
                <button className="btn sm primary" onClick={() => onDecide(a, "overturned")} data-testid="appeal-overturn">
                  Overturn
                </button>
                <button className="btn sm" onClick={() => onDecide(a, "upheld")} data-testid="appeal-uphold">
                  Uphold
                </button>
              </div>
            ) : null}
          </div>
          <div className="stack" style={{ alignItems: "flex-end", gap: 6 }}>
            <Badge tone={APPEAL_TONE[a.status] ?? "neutral"}>{a.status}</Badge>
            <time className="faint" style={{ fontSize: 12 }} title={date(a.created_at, true)}>
              {ago(a.created_at)}
            </time>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Reports({ data, onDecide }: { data: Moderation; onDecide: (id: string, action: "review" | "resolve" | "dismiss") => void }) {
  const rows = "reports" in data ? data.reports ?? [] : [];
  if (!rows.length) return <Empty icon={<ShieldCheck />} title="No reports here" text="Reports matching this status will appear here." />;
  return <div className="stack" style={{ padding: 20, gap: 16 }}>{rows.map(r => <article key={r.id} className="report-review">
    <div className="row wrap"><Badge tone={r.priority <= 1 ? "critical" : "warning"}>{r.status}</Badge><b>{r.reason.replaceAll("_", " ")}</b><span className="faint">{r.target_type} · {ago(r.created_at)}</span></div>
    {r.details && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{r.details}</p>}
    {r.preview && <blockquote className="report-quote">{r.preview}</blockquote>}
    <div className="row wrap"><code className="faint">{r.target_id}</code>{r.target_user_id && <Link className="link" href={`/users/${r.target_user_id}`}>Review {r.username ?? "member"} & history →</Link>}</div>
    {r.resolution && <p className="muted">Decision: {r.resolution}</p>}
    {["open", "reviewing"].includes(r.status) && <div className="row wrap">{r.status === "open" && <button className="btn sm" onClick={() => onDecide(r.id, "review")}>Review</button>}<button className="btn sm primary" onClick={() => onDecide(r.id, "resolve")}>Resolve</button><button className="btn sm ghost" onClick={() => onDecide(r.id, "dismiss")}>Dismiss</button></div>}
  </article>)}{"truncated" in data && data.truncated && <p className="faint">Showing the first 200 reports. Narrow your search or status to see more.</p>}</div>;
}
