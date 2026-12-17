"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, EyeOff, Image as ImageIcon, MessageSquareText, Search, Star } from "lucide-react";
import { FEEDBACK_CATEGORIES, FEEDBACK_STATUSES, type FeedbackCategory, type FeedbackStatus } from "../../../src/lib/feedback";
import { api, ApiError, ago, bytes, date, int, qs, useApi } from "@/lib/client";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, Pager, SkeletonRows, useToast, type Tone } from "./ui";
import { KV } from "./page-tools";
import { useDebounced } from "./hooks";

type Row = { id: string; category: FeedbackCategory; title: string | null; excerpt: string; status: FeedbackStatus; useful: boolean; moderated: boolean; has_screenshot: boolean; replies: number; username: string | null; created_at: string; updated_at: string };
type Event = { id: string; kind: "submitted" | "status" | "reply" | "note" | "useful" | "moderated" | "restored"; from_status: FeedbackStatus | null; to_status: FeedbackStatus | null; message: string; internal: boolean; created_at: string };
type Detail = {
  id: string; user_id: string | null; username: string | null; display_name: string | null; member_status: string | null; plan: string | null;
  category: FeedbackCategory; title: string | null; description: string; page: string; user_agent: string; status: FeedbackStatus;
  useful_at: string | null; moderated_at: string | null; moderation_note: string | null; created_at: string; updated_at: string;
  screenshot: { width: number; height: number; size: number } | null; member_total: number; member_useful: number; events: Event[];
};

const STATUSES = Object.keys(FEEDBACK_STATUSES) as FeedbackStatus[];
const TONE: Record<FeedbackStatus, Tone> = { received: "info", under_review: "neutral", planned: "neutral", in_progress: "warning", completed: "good", declined: "neutral" };
const statusLabel = (s: FeedbackStatus) => FEEDBACK_STATUSES[s].label;

export function FeedbackList() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("open");
  const [category, setCategory] = useState("all");
  const [view, setView] = useState("visible");
  const [page, setPage] = useState(1);
  const debounced = useDebounced(q.trim());
  const { data, error, mutate } = useApi<{ items: Row[]; total: number; page: number; pageSize: number; counts: Partial<Record<FeedbackStatus, number>>; extra: { useful: number; moderated: number; week: number } }>(`/api/feedback${qs({ q: debounced, status, category, view, page })}`);
  const open = data ? (["received", "under_review", "planned", "in_progress"] as FeedbackStatus[]).reduce((a, s) => a + (data.counts[s] ?? 0), 0) : 0;
  const reset = () => setPage(1);
  return (
    <div className="stack" style={{ gap: 18 }} data-testid="feedback">
      {data && (
        <div className="overview-pulse">
          <span><b>{int(data.counts.received ?? 0)}</b> new</span>
          <span><b>{int(open)}</b> open</span>
          <span><b>{int(data.extra.week)}</b> in the last 7 days</span>
          <span><b>{int(data.extra.useful)}</b> marked useful</span>
          <span><b>{int(data.extra.moderated)}</b> hidden</span>
        </div>
      )}
      <Card pad={false}>
        <div className="collection-toolbar">
          <label className="search"><Search size={16} aria-hidden /><input className="input" type="search" value={q} maxLength={120} placeholder="Search title, text or member" aria-label="Search feedback" onChange={(e) => { setQ(e.target.value); reset(); }} /></label>
          <select className="select" aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); reset(); }} data-testid="feedback-status">
            <option value="open">Open</option>
            <option value="all">Any status</option>
            {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}{data?.counts[s] ? ` (${data.counts[s]})` : ""}</option>)}
          </select>
          <select className="select" aria-label="Type" value={category} onChange={(e) => { setCategory(e.target.value); reset(); }}>
            <option value="all">All types</option>
            {(Object.keys(FEEDBACK_CATEGORIES) as FeedbackCategory[]).map((c) => <option key={c} value={c}>{FEEDBACK_CATEGORIES[c].label}</option>)}
          </select>
          <select className="select" aria-label="Show" value={view} onChange={(e) => { setView(e.target.value); reset(); }}>
            <option value="visible">Not hidden</option><option value="useful">Marked useful</option><option value="moderated">Hidden by the team</option><option value="all">Everything</option>
          </select>
        </div>
        {error ? <ErrorState error={error} retry={() => mutate()} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty icon={<MessageSquareText />} title="Nothing here" text={status === "open" ? "No open feedback. New submissions from the Feedback Center appear here." : "Try another filter."} /> : (
          <>
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Feedback</th><th>Type</th><th>From</th><th>Status</th><th>Sent</th></tr></thead>
              <tbody>{data.items.map((f) => (
                <tr key={f.id} data-testid="feedback-row">
                  <td style={{ maxWidth: 520 }}>
                    <Link href={`/feedback/${f.id}`} className="collection-name">{f.title || f.excerpt.slice(0, 80) || "Untitled"}</Link>
                    <div className="collection-meta" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      {f.useful && <span title="Marked useful"><Star size={12} aria-label="Marked useful" /></span>}
                      {f.moderated && <span title="Hidden by the team"><EyeOff size={12} aria-label="Hidden" /></span>}
                      {f.has_screenshot && <span title="Has a screenshot"><ImageIcon size={12} aria-label="Screenshot" /></span>}
                      {f.replies > 0 && <span>{f.replies} {f.replies === 1 ? "reply" : "replies"}</span>}
                      {f.title && <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.excerpt}</span>}
                    </div>
                  </td>
                  <td>{FEEDBACK_CATEGORIES[f.category]?.label ?? f.category}</td>
                  <td>{f.username ? `@${f.username}` : <span className="faint">Deleted account</span>}</td>
                  <td><Badge tone={TONE[f.status]}>{statusLabel(f.status)}</Badge></td>
                  <td className="muted" title={date(f.created_at, true)}>{ago(f.created_at)}</td>
                </tr>
              ))}</tbody>
            </table></div>
            <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}

type Act = "useful" | "not_useful" | "moderate" | "restore" | null;

export function FeedbackDetail({ id }: { id: string }) {
  const { data: f, error, mutate } = useApi<Detail>(`/api/feedback/${id}`);
  const [status, setStatus] = useState<FeedbackStatus | "">("");
  const [statusNote, setStatusNote] = useState("");
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [act, setAct] = useState<Act>(null);
  const toast = useToast();

  if (error && !f) return <ErrorState error={error} retry={() => mutate()} />;
  if (!f) return <Card><SkeletonRows rows={8} /></Card>;

  const send = async (key: string, body: Record<string, unknown>, done: string, after: () => void) => {
    setBusy(key);
    setErrors({});
    try {
      await api(`/api/feedback/${f.id}`, { body });
      toast("good", done);
      after();
      await mutate();
    } catch (e) {
      const msg = e instanceof ApiError ? (e.fields?.message ?? e.message) : "Something went wrong.";
      setErrors({ [key]: msg });
      if (e instanceof ApiError && e.code === "conflict") await mutate();
    } finally {
      setBusy(null);
    }
  };

  const next = status || f.status;
  return (
    <div className="stack" style={{ gap: 22 }} data-testid="feedback-detail">
      <div className="row between wrap">
        <Link href="/feedback" className="btn ghost sm"><ArrowLeft size={14} /> All feedback</Link>
        <div className="row" style={{ gap: 8 }}>
          {f.moderated_at ? <Badge tone="warning" icon={<EyeOff size={12} />}>Hidden by the team</Badge> : null}
          {f.useful_at ? <Badge tone="good" icon={<Star size={12} />}>Useful</Badge> : null}
          <Badge tone={TONE[f.status]}>{statusLabel(f.status)}</Badge>
        </div>
      </div>
      <div className="grid grid-main">
        <div className="stack" style={{ gap: 22 }}>
          <Card title={f.title || "Untitled feedback"} sub={`${FEEDBACK_CATEGORIES[f.category]?.label ?? f.category} · sent ${date(f.created_at, true)}`}>
            <p className="feedback-text">{f.description}</p>
            {f.screenshot && (
              <figure style={{ margin: "18px 0 0" }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- served by the admin with no-store headers */}
                <img className="shot" src={`/api/feedback/${f.id}/screenshot`} alt="Screenshot attached by the member" width={f.screenshot.width} height={f.screenshot.height} style={{ height: "auto" }} />
                <figcaption className="faint" style={{ fontSize: 12, marginTop: 6 }}>{f.screenshot.width}×{f.screenshot.height} · {bytes(f.screenshot.size)}</figcaption>
              </figure>
            )}
          </Card>

          <Card title="Answer the member" sub="They see your answer in the Feedback Center and get a notification.">
            <Field label="Answer" htmlFor="fb-reply" error={errors.reply}>
              <textarea id="fb-reply" className="textarea" rows={4} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} disabled={!!f.moderated_at} data-testid="feedback-reply" />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
              <button className="btn primary sm" disabled={busy !== null || reply.trim().length < 2 || !!f.moderated_at} onClick={() => send("reply", { action: "reply", message: reply.trim() }, "Answer sent", () => setReply(""))} data-testid="feedback-reply-send">Send answer</button>
            </div>
            {f.moderated_at && <p className="faint" style={{ marginTop: 8 }}>Hidden feedback can’t be answered. Restore it first.</p>}
          </Card>

          <Card title="History">
            <ol className="timeline">
              {f.events.map((e) => (
                <li key={e.id} className={e.kind === "reply" ? "reply" : e.internal ? "internal" : ""}>
                  <span className="dot" aria-hidden />
                  <div>
                    <div className="meta">{eventLabel(e)} · <span title={date(e.created_at, true)}>{ago(e.created_at)}</span>{e.internal ? " · team only" : ""}</div>
                    {e.message && <div className="body">{e.message}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="stack" style={{ gap: 22 }}>
          <Card title="Status">
            <Field label="Move to" htmlFor="fb-status" error={errors.status}>
              <select id="fb-status" className="select" value={next} onChange={(e) => setStatus(e.target.value as FeedbackStatus)} data-testid="feedback-next">
                {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
              </select>
            </Field>
            <Field label="Message to the member" htmlFor="fb-status-note" hint="Optional. Shown with the status change.">
              <textarea id="fb-status-note" className="textarea" rows={2} maxLength={2000} value={statusNote} onChange={(e) => setStatusNote(e.target.value)} />
            </Field>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
              <button className="btn sm" disabled={busy !== null || next === f.status} onClick={() => send("status", { action: "status", status: next, expected: f.status, message: statusNote.trim() }, "Status changed", () => { setStatus(""); setStatusNote(""); })} data-testid="feedback-status-save">Change status</button>
            </div>
          </Card>

          <Card title="Member">
            <KV rows={[
              ["Account", f.user_id ? <Link href={`/users/${f.user_id}`}>{f.display_name || (f.username ? `@${f.username}` : "Member")}</Link> : <span className="faint">Deleted</span>],
              ["Plan", f.plan ? f.plan.toUpperCase() : "—"],
              ["Feedback sent", int(f.member_total)],
              ["Marked useful", int(f.member_useful)],
              ["Page", f.page ? <span className="mono" style={{ fontSize: 12 }}>{f.page}</span> : "—"],
              ["Browser", <span key="ua" className="faint" style={{ fontSize: 12 }} title={f.user_agent}>{f.user_agent ? f.user_agent.slice(0, 60) : "—"}</span>],
            ]} />
          </Card>

          <Card title="Useful and moderation" sub="Marking feedback useful counts toward the member's “useful feedback” quests. Only do this for contributions that helped.">
            <div className="stack" style={{ gap: 8 }}>
              {f.useful_at
                ? <button className="btn sm" onClick={() => setAct("not_useful")} disabled={!!f.moderated_at}>Remove “useful”</button>
                : <button className="btn sm" onClick={() => setAct("useful")} disabled={!!f.moderated_at} data-testid="feedback-useful"><Star size={14} /> Mark as useful</button>}
              {f.moderated_at
                ? <button className="btn sm" onClick={() => setAct("restore")}>Restore</button>
                : <button className="btn sm danger" onClick={() => setAct("moderate")} data-testid="feedback-hide"><EyeOff size={14} /> Hide as inappropriate</button>}
              {f.moderation_note && <p className="faint" style={{ margin: 0 }}>Hidden because: {f.moderation_note}</p>}
            </div>
          </Card>

          <Card title="Team note" sub="Only the team sees notes.">
            <Field label="Note" htmlFor="fb-note" error={errors.note}><textarea id="fb-note" className="textarea" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
              <button className="btn sm" disabled={busy !== null || note.trim().length < 2} onClick={() => send("note", { action: "note", message: note.trim() }, "Note added", () => setNote(""))}>Add note</button>
            </div>
          </Card>
        </div>
      </div>

      <ActionModal
        open={act !== null}
        onClose={() => setAct(null)}
        title={act === "useful" ? "Mark as useful" : act === "not_useful" ? "Remove “useful”" : act === "moderate" ? "Hide this feedback" : "Restore this feedback"}
        tone={act === "moderate" ? "danger" : "primary"}
        description={act === "useful" ? "The member sees that the team found it useful, and it counts toward their feedback quests." : act === "not_useful" ? "It stops counting toward the member's quests. Coins already claimed stay." : act === "moderate" ? "The member no longer sees it in their list and it stops counting for quests. Nothing is deleted." : "It shows in the member's list again."}
        confirmLabel={act === "moderate" ? "Hide" : act === "restore" ? "Restore" : "Save"}
        onSubmit={async ({ reason }) => {
          const body = act === "useful" || act === "not_useful" ? { action: "useful", useful: act === "useful", reason } : { action: act, reason };
          await api(`/api/feedback/${f.id}`, { body });
          toast("good", "Saved");
          await mutate();
        }}
        testId="feedback-act"
      />
    </div>
  );
}

function eventLabel(e: Event) {
  switch (e.kind) {
    case "submitted": return "Sent by the member";
    case "status": return e.from_status && e.to_status ? `${statusLabel(e.from_status)} → ${statusLabel(e.to_status)}` : "Status changed";
    case "reply": return "Team answer";
    case "note": return "Team note";
    case "useful": return e.internal ? "“Useful” removed" : "Marked as useful";
    case "moderated": return "Hidden by the team";
    case "restored": return "Restored";
  }
}
