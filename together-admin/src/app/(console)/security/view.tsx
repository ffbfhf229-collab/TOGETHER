"use client";
import Link from "next/link";
import { Fragment, useState } from "react";
import { Activity, CheckCircle2, ChevronDown, ChevronRight, KeyRound, Link2, Lock, LogIn, LogOut, Search, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { ago, api, date, int, qs, useApi } from "@/lib/client";
import type { Security } from "@/lib/types";
import { ActionModal, Badge, Card, Empty, ErrorState, Pager, SkeletonRows, SkeletonStats, Stat, useToast, type Tone } from "@/components/ui";
import { Toolbar } from "@/components/page-tools";
import { useDebounced } from "@/components/hooks";

type View = "audit" | "logins" | "sessions" | "events";
type List = Security["list"];
type AuditItem = { id: string; seq: string; at: string; action: string; target_type: string | null; target_id: string | null; reason: string | null; metadata: Record<string, unknown>; ip: string | null; hash: string };
type EventItem = { id: string; at: string; kind: string; ip: string | null; user_agent: string | null; session_id: string | null; detail: Record<string, unknown> };
type SessionItem = { id: string; ref: string; stage: string; created_at: string; last_seen_at: string; expires_at: string; ip: string | null; user_agent: string | null; revoked_at: string | null; revoked_reason: string | null; current: boolean; state: string };

const VIEWS: [View, string][] = [
  ["audit", "Admin actions"],
  ["logins", "Sign-ins"],
  ["sessions", "Sessions"],
  ["events", "All security events"],
];

const EVENT: Record<string, [Tone, string]> = {
  login_success: ["good", "Signed in"],
  login_password_ok: ["info", "Password OK, waiting for code"],
  login_failure: ["serious", "Wrong password"],
  login_blocked: ["critical", "Blocked (locked out)"],
  login_refused: ["warning", "Refused"],
  lockout: ["critical", "Lockout"],
  mfa_success: ["good", "Code accepted"],
  mfa_failure: ["serious", "Wrong code"],
  logout: ["neutral", "Signed out"],
  session_expired: ["neutral", "Session expired"],
  session_revoked: ["warning", "Session ended"],
  password_changed: ["info", "Password changed"],
  totp_enabled: ["good", "2FA turned on"],
  totp_disabled: ["warning", "2FA turned off"],
  step_up_failure: ["serious", "Wrong password (confirmation)"],
  ip_denied: ["critical", "IP not allowed"],
};

const AREAS: [string, string][] = [
  ["", "All areas"],
  ["user.", "Users"],
  ["appeal.", "Appeals"],
  ["platform.", "Platform"],
  ["announcement.", "Announcements"],
  ["release.", "Releases"],
  ["deploy.", "Deploys"],
  ["rollback.", "Rollbacks"],
  ["settings.", "Settings"],
  ["security.", "Security"],
  ["auth.", "Sign-in"],
];

const browser = (ua: string | null) => {
  if (!ua) return "—";
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /node|undici|curl/i.test(ua) ? "Script" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
};

export function SecurityView() {
  const [view, setView] = useState<View>("audit");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);
  const { data, error, mutate } = useApi<Security>(`/api/security${qs({ view, q: dq || undefined, kind: kind || undefined, page })}`, { keepPreviousData: true });
  const [ending, setEnding] = useState<{ scope: "one" | "others"; s?: SessionItem } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toast = useToast();

  const switchView = (v: View) => {
    setView(v);
    setKind("");
    setQ("");
    setPage(1);
  };

  if (error && !data) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data)
    return (
      <div className="stack" style={{ gap: 18 }}>
        <SkeletonStats />
        <div className="card">
          <SkeletonRows rows={10} />
        </div>
      </div>
    );

  const { summary, list } = data;
  const p = summary.posture;
  const posture: [boolean, string, string][] = [
    [p.twoFactor, "Two-factor authentication", p.twoFactor ? "On" : "Off: anyone with the password can sign in"],
    [!p.temporaryPassword, "Password", p.temporaryPassword ? "Still the temporary development password" : "Changed from the temporary password"],
    [p.httpsOnly, "Cookies", p.httpsOnly ? "Secure (HTTPS only)" : "Not marked Secure (local HTTP)"],
    [p.ipAllowList, "IP allow-list", p.ipAllowList ? "Only listed addresses can reach the console" : "Not set: any address can reach the sign-in page"],
    [p.productionRules, "Production rules", p.productionRules ? "Enforced: strong password and 2FA required" : "Off (development)"],
  ];

  return (
    <>
      <Toolbar onRefresh={() => mutate()} />
      <div className="stack" style={{ gap: 18 }} data-testid="security">
        {!summary.chain.intact && (
          <div className="banner" role="alert" data-testid="chain-broken">
            <ShieldAlert size={16} />
            <span>
              The audit log hash chain is broken at entry #{summary.chain.firstBroken}. An entry was changed or removed outside this console. Investigate before trusting the log after that point.
            </span>
          </div>
        )}
        <div className="grid grid-4">
          <Stat label="Failed sign-ins (24 h)" icon={<XCircle />} value={int(summary.counts.failed24h)} foot={`${int(summary.counts.lockouts7d)} lockouts in 7 days`} />
          <Stat label="Successful sign-ins (24 h)" icon={<LogIn />} value={int(summary.counts.success24h)} foot={`${int(summary.counts.active_sessions)} active session${summary.counts.active_sessions === 1 ? "" : "s"}`} />
          <Stat label="Admin actions (24 h)" icon={<Activity />} value={int(summary.counts.admin_actions24h)} foot={`${int(summary.counts.config_changes7d)} config changes · ${int(summary.counts.deploys7d)} deploys in 7 days`} />
          <Stat
            testId="audit-chain"
            label="Audit log"
            icon={<Link2 />}
            value={summary.chain.intact ? "Intact" : "Broken"}
            foot={summary.chain.intact ? `${int(summary.chain.checked)} entries verified` : `First bad entry #${summary.chain.firstBroken}`}
          />
        </div>

        <div className="grid grid-2">
          <Card title="Security posture" actions={<Link className="btn ghost sm" href="/settings">Settings</Link>}>
            <div data-testid="posture">
              {posture.map(([ok, name, detail]) => (
                <div className="health" key={name}>
                  {ok ? <CheckCircle2 size={16} className="status-ok" aria-label="OK" /> : <ShieldAlert size={16} className="status-warn" aria-label="Needs attention" />}
                  <span className="name">{name}</span>
                  <span className="detail">{detail}</span>
                </div>
              ))}
              <div className="health">
                <Lock size={16} className="status-off" aria-hidden />
                <span className="name">Session limits</span>
                <span className="detail">
                  Ends after {p.idleMinutes} min idle or {p.sessionHours} h in total
                </span>
              </div>
            </div>
          </Card>
          <Card title="Sign-in protection" sub={`${summary.limits.perIp} wrong attempts per address (${summary.limits.global} overall) within ${summary.limits.windowMin} min lock sign-in for ${summary.limits.baseLockMin} min, doubling up to ${summary.limits.maxLockMin / 60} h.`} pad={false}>
            {summary.throttle.length ? (
              <div className="table-wrap">
                <table className="table" data-testid="throttle">
                  <thead>
                    <tr>
                      <th>Scope</th>
                      <th className="num">Failures</th>
                      <th>State</th>
                      <th className="num">Lockouts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.throttle.map((t, i) => (
                      <tr key={i}>
                        <td className="mono">{t.scope === "global" ? "All addresses" : t.ip}</td>
                        <td className="num">{int(t.failures)}</td>
                        <td>{t.locked ? <Badge tone="critical">Locked {t.locked_until ? `until ${date(t.locked_until, true)}` : ""}</Badge> : <Badge tone="warning">Counting</Badge>}</td>
                        <td className="num">{int(t.lockouts)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty icon={<ShieldCheck />} title="No recent failed sign-ins" text="Addresses with wrong attempts in the current window, or locked out, show here." />
            )}
          </Card>
        </div>

        <Card pad={false}>
          <div className="tabs" role="tablist" style={{ padding: "0 20px" }}>
            {VIEWS.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={view === k} onClick={() => switchView(k)} data-testid={`tab-${k}`}>
                {label}
              </button>
            ))}
          </div>
          {view !== "sessions" && (
            <div className="filters" style={{ padding: "0 20px 14px" }}>
              <div className="search">
                <Search size={15} aria-hidden />
                <input
                  className="input"
                  placeholder={view === "audit" ? "Search action, target or reason" : "Search IP address or browser"}
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Search"
                  data-testid="security-search"
                />
              </div>
              <select
                className="select"
                aria-label={view === "audit" ? "Area" : "Event"}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setPage(1);
                }}
              >
                {view === "audit"
                  ? AREAS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))
                  : [["", "All events"] as [string, string], ...Object.entries(EVENT).map(([k, [, l]]) => [k, l] as [string, string])].map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
              </select>
            </div>
          )}
          {view === "sessions" && (
            <div className="row between" style={{ padding: "0 20px 14px" }}>
              <span className="muted" style={{ fontSize: 12.5 }}>
                A session ends when you sign out, after {p.idleMinutes} minutes without activity, or after {p.sessionHours} hours.
              </span>
              <button className="btn sm danger" onClick={() => setEnding({ scope: "others" })} disabled={!list.items.some((s) => (s as SessionItem).state === "active" && !(s as SessionItem).current)} data-testid="end-other-sessions">
                <LogOut size={13} /> End all other sessions
              </button>
            </div>
          )}
          <ListTable list={list} open={open} toggle={(id) => setOpen((o) => ({ ...o, [id]: !o[id] }))} onEnd={(s) => setEnding({ scope: "one", s })} />
          <div style={{ padding: "0 20px 16px" }}>
            <Pager page={page} total={list.total} pageSize={list.pageSize} onPage={setPage} />
          </div>
        </Card>
      </div>

      <ActionModal
        open={!!ending}
        onClose={() => setEnding(null)}
        title={ending?.scope === "others" ? "End all other sessions?" : "End this session?"}
        description={ending?.scope === "others" ? "Every browser except this one is signed out immediately." : ending?.s ? `${browser(ending.s.user_agent)} · ${ending.s.ip ?? "unknown address"}, started ${ago(ending.s.created_at)}. It is signed out immediately.` : undefined}
        confirmLabel="End session"
        tone="danger"
        testId="modal-end-session"
        onSubmit={async ({ reason }) => {
          if (!ending) return;
          const res = await api<{ ended: number }>("/api/security/sessions", { method: "POST", body: { scope: ending.scope, ...(ending.s ? { id: ending.s.id } : {}), reason } });
          toast("good", `${int(res.ended)} session${res.ended === 1 ? "" : "s"} ended.`);
          await mutate();
        }}
      />
    </>
  );
}

function ListTable({ list, open, toggle, onEnd }: { list: List; open: Record<string, boolean>; toggle: (id: string) => void; onEnd: (s: SessionItem) => void }) {
  if (!list.items.length)
    return (
      <div style={{ padding: "0 20px" }}>
        <Empty icon={<KeyRound />} title="Nothing to show" text="No entries match these filters." />
      </div>
    );

  if (list.view === "sessions") {
    const items = list.items as unknown as SessionItem[];
    return (
      <div className="table-wrap">
        <table className="table" data-testid="sessions-table">
          <thead>
            <tr>
              <th>Browser</th>
              <th>Address</th>
              <th>Started</th>
              <th>Last active</th>
              <th>State</th>
              <th style={{ textAlign: "right" }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id}>
                <td>
                  {browser(s.user_agent)}
                  {s.current && (
                    <>
                      {" "}
                      <Badge tone="info">This browser</Badge>
                    </>
                  )}
                  <div className="faint mono" style={{ fontSize: 11.5 }}>
                    {s.ref}
                    {s.stage === "mfa" ? " · waiting for code" : ""}
                  </div>
                </td>
                <td className="mono">{s.ip ?? "—"}</td>
                <td className="muted" title={date(s.created_at, true)}>
                  {ago(s.created_at)}
                </td>
                <td className="muted" title={date(s.last_seen_at, true)}>
                  {ago(s.last_seen_at)}
                </td>
                <td>
                  {s.state === "active" ? <Badge tone="good">Active</Badge> : s.state === "ended" ? <Badge title={s.revoked_reason ?? undefined}>Ended{s.revoked_reason ? `: ${s.revoked_reason.replace(/_/g, " ")}` : ""}</Badge> : <Badge>Expired</Badge>}
                </td>
                <td style={{ textAlign: "right" }}>
                  {s.state === "active" && !s.current && (
                    <button className="btn ghost sm" onClick={() => onEnd(s)} data-testid="end-session">
                      End
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (list.view === "audit") {
    const items = list.items as unknown as AuditItem[];
    return (
      <div className="table-wrap">
        <table className="table" data-testid="audit-table">
          <thead>
            <tr>
              <th style={{ width: 28 }} aria-label="Expand" />
              <th className="num">#</th>
              <th>When</th>
              <th>Action</th>
              <th>Target</th>
              <th>Reason</th>
              <th>Address</th>
            </tr>
          </thead>
          <tbody>
            {items.map((a) => (
              <Fragment key={a.id}>
                <tr>
                  <td>
                    <button className="btn ghost sm" style={{ padding: 4 }} aria-expanded={!!open[a.id]} aria-label="Details" onClick={() => toggle(a.id)}>
                      {open[a.id] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                  </td>
                  <td className="num mono">{a.seq}</td>
                  <td className="muted" title={date(a.at, true)} style={{ whiteSpace: "nowrap" }}>
                    {ago(a.at)}
                  </td>
                  <td className="mono" style={{ fontSize: 12.5 }}>
                    {a.action}
                  </td>
                  <td>
                    {a.target_type ? (
                      a.target_type === "user" && a.target_id ? (
                        <Link href={`/users/${a.target_id}`}>user {a.target_id.slice(0, 8)}</Link>
                      ) : (
                        <span>
                          {a.target_type} <span className="faint mono">{a.target_id?.slice(0, 18)}</span>
                        </span>
                      )
                    ) : (
                      "—"
                    )}
                  </td>
                  <td style={{ maxWidth: 320, overflowWrap: "anywhere" }}>{a.reason ?? <span className="faint">—</span>}</td>
                  <td className="mono">{a.ip ?? "—"}</td>
                </tr>
                {open[a.id] && (
                  <tr>
                    <td />
                    <td colSpan={6}>
                      <div className="faint" style={{ fontSize: 12, marginBottom: 6 }}>
                        {date(a.at, true)} · hash <span className="mono">{a.hash}…</span>
                      </div>
                      <pre className="code-box" style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                        {JSON.stringify(a.metadata, null, 2)}
                      </pre>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const items = list.items as unknown as EventItem[];
  return (
    <div className="table-wrap">
      <table className="table" data-testid="events-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Event</th>
            <th>Address</th>
            <th>Browser</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => {
            const [tone, label] = EVENT[e.kind] ?? ["neutral", e.kind];
            const detail = Object.entries(e.detail ?? {})
              .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
              .join(" · ");
            return (
              <tr key={e.id}>
                <td className="muted" title={date(e.at, true)} style={{ whiteSpace: "nowrap" }}>
                  {ago(e.at)}
                </td>
                <td>
                  <Badge tone={tone}>{label}</Badge>
                </td>
                <td className="mono">{e.ip ?? "—"}</td>
                <td title={e.user_agent ?? undefined}>{browser(e.user_agent)}</td>
                <td className="faint" style={{ fontSize: 12, maxWidth: 360, overflowWrap: "anywhere" }}>
                  {detail || "—"}
                  {e.session_id ? ` · session ${e.session_id}` : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
