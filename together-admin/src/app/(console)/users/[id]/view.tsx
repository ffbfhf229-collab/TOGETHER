"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Ban, Clock, Copy, MessageSquareWarning, NotebookPen, ShieldCheck } from "lucide-react";
import { api, ago, date, initials, int, money, until, useApi } from "@/lib/client";
import type { UserProfile } from "@/lib/types";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, SkeletonRows, SubStatus, UserStatus, useToast, type Tone } from "@/components/ui";
import { KV } from "@/components/page-tools";

type Mod = { id: string; kind: string; reason: string; expires_at: string | null; metadata: Record<string, unknown> | null; created_at: string };
type Safety = { id: string; kind: string; scope: string; category: string; explanation: string; source: string; status: string; starts_at: string | null; ends_at: string | null; created_at: string };
type Payment = { id: string; kind: string; plan: string | null; amount_cents: number; currency: string; status: string; description: string; created_at: string; stripe_payment_intent_id: string | null };
type Sub = { id: string; plan: string; source: string; status: string; current_period_end: string | null; cancel_at_period_end: boolean; canceled_at: string | null; created_at: string };
type Appeal = { id: string; target_type: string; status: string; message: string; resolution: string | null; created_at: string; handled_at: string | null };
type Staff = { id: string; action: string; details: Record<string, unknown> | null; created_at: string };
type PostRow = { id: string; title: string; status: string; created_at: string };

const CATEGORIES: [string, string][] = [
  ["community_guidelines", "Community guidelines"],
  ["harassment", "Harassment"],
  ["threat", "Threats"],
  ["spam", "Spam"],
  ["scam", "Scam"],
  ["phishing", "Phishing"],
  ["impersonation", "Impersonation"],
  ["contact_sharing", "Sharing contact details"],
  ["self_harm_incitement", "Self-harm incitement"],
  ["grooming", "Grooming"],
];

const MOD_TONE: Record<string, Tone> = { ban: "critical", suspension: "warning", warning: "serious", unban: "good", note: "neutral", appeal_upheld: "neutral", appeal_overturned: "good" };
const PAY_TONE: Record<string, Tone> = { paid: "good", pending: "warning", failed: "critical", refunded: "serious" };

type Action = "warn" | "suspend" | "ban" | "unban" | "note";

export function UserView({ id }: { id: string }) {
  const { data, error, mutate } = useApi<UserProfile>(`/api/users/${id}`);
  const [action, setAction] = useState<Action | null>(null);
  const [tab, setTab] = useState<"moderation" | "activity" | "payments" | "appeals">("moderation");
  const toast = useToast();

  if (error && !data) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data) return <Card><SkeletonRows rows={10} /></Card>;

  const u = data.user;
  const name = u.username ?? u.display_name ?? "No profile";
  const restricted = u.status === "banned" || u.status === "suspended";
  const deleted = u.status === "deleted";
  const mods = data.moderation as unknown as Mod[];
  const safety = data.safety as unknown as Safety[];
  const payments = data.payments as unknown as Payment[];
  const subs = data.subscriptions as unknown as Sub[];
  const appeals = data.appeals as unknown as Appeal[];
  const staff = data.staffLog as unknown as Staff[];
  const posts = data.recentPosts as unknown as PostRow[];
  const act = data.activity as unknown as Record<string, number>;
  const rep = data.reports as unknown as Record<string, number>;

  const run = async (body: Record<string, unknown>, done: string) => {
    await api(`/api/users/${id}/actions`, { body });
    toast("good", done);
    await mutate();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(u.id);
      toast("info", "User ID copied.");
    } catch {
      /* clipboard not allowed */
    }
  };

  return (
    <div className="stack" style={{ gap: 18 }} data-testid="user-profile">
      <div>
        <Link href="/users" className="btn ghost sm">
          <ArrowLeft size={14} /> All users
        </Link>
      </div>

      <div className="grid grid-main">
        <Card>
          <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
            <span className="avatar" style={{ width: 56, height: 56, fontSize: 18, borderRadius: 16 }} aria-hidden>
              {initials(name)}
            </span>
            <div className="stack" style={{ gap: 6, flex: 1, minWidth: 0 }}>
              <div className="row wrap" style={{ gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>{name}</h2>
                <UserStatus status={u.status} />
                <Badge tone={u.plan === "free" ? "neutral" : "info"}>{u.plan}</Badge>
                {u.role !== "user" && <Badge tone="info">in-app {u.role}</Badge>}
              </div>
              <span className="muted">{u.email}</span>
              <button className="btn ghost sm mono" style={{ alignSelf: "flex-start", paddingLeft: 0 }} onClick={copy} title="Copy user ID">
                {u.id} <Copy size={12} />
              </button>
              {restricted && (
                <div className="banner critical" style={{ margin: "6px 0 0" }}>
                  <Ban size={16} />
                  <span>
                    {u.status === "banned" ? "Permanently banned" : `Suspended ${u.suspended_until ? `until ${date(u.suspended_until, true)} (${until(u.suspended_until)})` : ""}`}
                    {u.status_reason ? ` · ${u.status_reason}` : ""}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="row wrap" style={{ marginTop: 18, gap: 8 }}>
            <button className="btn" onClick={() => setAction("warn")} disabled={deleted} data-testid="action-warn">
              <MessageSquareWarning size={15} /> Warn
            </button>
            <button className="btn" onClick={() => setAction("suspend")} disabled={deleted || u.status === "banned"} data-testid="action-suspend">
              <Clock size={15} /> {u.status === "suspended" ? "Change suspension" : "Suspend"}
            </button>
            <button className="btn danger" onClick={() => setAction("ban")} disabled={deleted || u.status === "banned"} data-testid="action-ban">
              <Ban size={15} /> Ban permanently
            </button>
            {restricted && (
              <button className="btn primary" onClick={() => setAction("unban")} data-testid="action-unban">
                <ShieldCheck size={15} /> {u.status === "banned" ? "Unban" : "Lift suspension"}
              </button>
            )}
            <button className="btn ghost" onClick={() => setAction("note")} data-testid="action-note">
              <NotebookPen size={15} /> Internal note
            </button>
          </div>
        </Card>
        <Card title="Account">
          <KV
            rows={[
              ["Registered", date(u.created_at, true)],
              ["Last active", u.last_active_at ? ago(u.last_active_at) : "Never"],
              ["E-mail verified", u.email_verified_at ? date(u.email_verified_at) : "No"],
              ["Age verified", u.age_verified ? "Yes" : "No"],
              ["Location", [u.city, u.country_code].filter(Boolean).join(", ") || "—"],
              ["Stripe customer", u.stripe_customer_id ? <span key="c" className="mono">{u.stripe_customer_id}</span> : "—"],
              ["Active app sessions", int(act.active_sessions)],
            ]}
          />
        </Card>
      </div>

      <div className="tabs" role="tablist">
        {(
          [
            ["moderation", `Moderation (${mods.length + safety.length})`],
            ["activity", "Activity"],
            ["payments", `Payments (${payments.length})`],
            ["appeals", `Appeals & reports (${appeals.length})`],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      {tab === "moderation" && (
        <div className="grid grid-2">
          <Card title="Owner moderation history" sub="Append-only: entries are never edited or deleted" pad={false}>
            {mods.length ? (
              <ul className="feed" style={{ padding: "4px 20px 10px" }} data-testid="moderation-history">
                {mods.map((m) => (
                  <li key={m.id}>
                    <div className="body">
                      <b>
                        <Badge tone={MOD_TONE[m.kind] ?? "neutral"}>{m.kind.replace(/_/g, " ")}</Badge>
                        {m.expires_at ? <span className="faint" style={{ marginLeft: 8, fontWeight: 400 }}>until {date(m.expires_at, true)}</span> : null}
                      </b>
                      <p>{m.reason}</p>
                    </div>
                    <time dateTime={m.created_at} title={date(m.created_at, true)}>
                      {ago(m.created_at)}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No owner actions yet" />
            )}
          </Card>
          <Card title="In-app safety actions" sub="Warnings and restrictions the member sees on their Safety page" pad={false}>
            {safety.length ? (
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    {safety.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <Badge tone={s.kind === "warning" ? "serious" : "warning"}>{s.kind.replace(/_/g, " ")}</Badge>
                        </td>
                        <td className="muted">{s.category.replace(/_/g, " ")}</td>
                        <td>
                          <Badge tone={s.status === "active" ? "warning" : "neutral"}>{s.status}</Badge>
                        </td>
                        <td className="muted">{date(s.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No in-app safety actions" />
            )}
          </Card>
        </div>
      )}

      {tab === "activity" && (
        <div className="grid grid-3">
          <Card title="Content">
            <KV
              rows={[
                ["Posts", int(act.posts)],
                ["Posts removed", int(act.posts_removed)],
                ["Events created", int(act.events)],
                ["Communities owned", int(act.communities_owned)],
                ["Clubs owned", int(act.clubs_owned)],
              ]}
            />
          </Card>
          <Card title="Reports">
            <KV
              rows={[
                ["Reports about this member", int(rep.received)],
                ["Still open", int(rep.open)],
                ["Reports filed by this member", int(rep.filed)],
              ]}
            />
          </Card>
          <Card title="Recent posts" pad={false}>
            {posts.length ? (
              <ul className="feed" style={{ padding: "4px 20px 10px" }}>
                {posts.map((p) => (
                  <li key={p.id}>
                    <div className="body">
                      <b>{p.title}</b>
                      <p>{p.status}</p>
                    </div>
                    <time>{ago(p.created_at)}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No posts" />
            )}
          </Card>
          <Card title="In-app staff log" sub="From the app's own audit log" pad={false} className="span-3">
            {staff.length ? (
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    {staff.map((s) => (
                      <tr key={s.id}>
                        <td className="mono">{s.action}</td>
                        <td className="muted">{s.details && typeof s.details.via === "string" ? `via ${s.details.via.replace(/_/g, " ")}` : ""}</td>
                        <td className="muted">{date(s.created_at, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="Nothing logged" />
            )}
          </Card>
        </div>
      )}

      {tab === "payments" && (
        <div className="grid grid-2">
          <Card title="Payments" sub="Recorded from verified Stripe webhooks" pad={false}>
            {payments.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Status</th>
                      <th className="num">Amount</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td>{p.description || [p.kind, p.plan].filter(Boolean).join(" · ")}</td>
                        <td>
                          <Badge tone={PAY_TONE[p.status] ?? "neutral"}>{p.status}</Badge>
                        </td>
                        <td className="num">{money(p.amount_cents, p.currency)}</td>
                        <td className="muted">{date(p.created_at, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No payments" />
            )}
          </Card>
          <Card title="Subscriptions" pad={false}>
            {subs.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Plan</th>
                      <th>Source</th>
                      <th>Status</th>
                      <th>Renews / ends</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subs.map((s) => (
                      <tr key={s.id}>
                        <td>{s.plan}</td>
                        <td className="muted">{s.source === "admin_grant" ? "Granted" : "Stripe"}</td>
                        <td>
                          <SubStatus status={s.status} canceling={s.cancel_at_period_end && s.status === "active"} />
                        </td>
                        <td className="muted">{s.current_period_end ? date(s.current_period_end) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No subscriptions" />
            )}
          </Card>
        </div>
      )}

      {tab === "appeals" && (
        <Card title="Appeals" pad={false} actions={<Link className="btn ghost sm" href="/moderation">Review appeals</Link>}>
          {appeals.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>About</th>
                    <th>Message</th>
                    <th>Status</th>
                    <th>Decision</th>
                    <th>Filed</th>
                  </tr>
                </thead>
                <tbody>
                  {appeals.map((a) => (
                    <tr key={a.id}>
                      <td>{a.target_type.replace(/_/g, " ")}</td>
                      <td className="muted" style={{ maxWidth: 320 }}>{a.message}</td>
                      <td>
                        <Badge tone={a.status === "open" ? "warning" : a.status === "overturned" ? "good" : "neutral"}>{a.status}</Badge>
                      </td>
                      <td className="muted">{a.resolution ?? "—"}</td>
                      <td className="muted">{date(a.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No appeals" />
          )}
        </Card>
      )}

      <ActionModal
        open={action === "warn"}
        onClose={() => setAction(null)}
        testId="modal-warn"
        title={`Warn ${name}`}
        description="The member sees this warning on their Safety page and gets a notification."
        confirmLabel="Send warning"
        extra={(f, set, errors) => (
          <>
            <Field label="Category" htmlFor="warn-category">
              <select id="warn-category" className="select" value={f.category ?? "community_guidelines"} onChange={(e) => set("category", e.target.value)}>
                {CATEGORIES.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Message to the member" htmlFor="warn-message" error={errors.message}>
              <textarea id="warn-message" name="message" className="textarea" maxLength={600} value={f.message ?? ""} onChange={(e) => set("message", e.target.value)} />
            </Field>
          </>
        )}
        onSubmit={({ reason, fields }) => run({ action: "warn", reason, message: fields.message ?? "", category: fields.category ?? "community_guidelines" }, "Warning sent.")}
      />
      <ActionModal
        open={action === "suspend"}
        onClose={() => setAction(null)}
        testId="modal-suspend"
        title={`Suspend ${name}`}
        description="The member cannot use TOGETHER until the suspension ends. It ends automatically."
        confirmLabel="Suspend"
        tone="danger"
        extra={(f, set, errors) => (
          <Field label="Length (days, 1–365)" htmlFor="suspend-days" error={errors.days}>
            <input id="suspend-days" name="days" className="input" type="number" min={1} max={365} value={f.days ?? "7"} onChange={(e) => set("days", e.target.value)} />
          </Field>
        )}
        onSubmit={({ reason, fields }) => run({ action: "suspend", reason, days: Number(fields.days ?? 7) }, "Member suspended.")}
      />
      <ActionModal
        open={action === "ban"}
        onClose={() => setAction(null)}
        testId="modal-ban"
        title={`Ban ${name} permanently`}
        description="The member is signed out everywhere and cannot sign in again until unbanned. They can still appeal."
        confirmLabel="Ban permanently"
        tone="danger"
        onSubmit={({ reason }) => run({ action: "ban", reason }, "Member banned.")}
      />
      <ActionModal
        open={action === "unban"}
        onClose={() => setAction(null)}
        testId="modal-unban"
        title={u.status === "banned" ? `Unban ${name}` : `Lift ${name}'s suspension`}
        description="The account becomes active again. The earlier ban or suspension stays in the history."
        confirmLabel={u.status === "banned" ? "Unban" : "Lift suspension"}
        onSubmit={({ reason }) => run({ action: "unban", reason }, "Account restored.")}
      />
      <ActionModal
        open={action === "note"}
        onClose={() => setAction(null)}
        testId="modal-note"
        title="Add an internal note"
        description="Only visible here. The member is not told."
        reasonLabel="Note"
        confirmLabel="Save note"
        onSubmit={({ reason }) => run({ action: "note", reason }, "Note saved.")}
      />
    </div>
  );
}
