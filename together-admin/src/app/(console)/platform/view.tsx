"use client";
import { useState } from "react";
import { AlertTriangle, Bug, Clock, Construction, Cpu, Flag, UserPlus } from "lucide-react";
import { ago, api, bytes, date, int, useApi } from "@/lib/client";
import type { Platform } from "@/lib/types";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, HealthIcon, SkeletonRows, SkeletonStats, Stat, Switch, useToast } from "@/components/ui";
import { KV, Toolbar } from "@/components/page-tools";

type Flag = Platform["flags"][number];
type Pending =
  | { kind: "registrations"; value: boolean }
  | { kind: "maintenance"; value: boolean }
  | { kind: "message"; value: string }
  | { kind: "flag"; flag: Flag; value: boolean };

const CHECK_NAMES: [keyof Platform["health"]["checks"], string][] = [
  ["database", "Database"],
  ["app", "TOGETHER app"],
  ["stripe", "Stripe API"],
  ["render", "Render (deploys)"],
  ["github", "GitHub (source)"],
];

function uptime(s: number) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

export function PlatformView() {
  const { data, error, mutate } = useApi<Platform>("/api/platform");
  const [pending, setPending] = useState<Pending | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const toast = useToast();

  const msg = message ?? data?.settings.maintenance_message ?? "";

  const submit = async ({ reason }: { reason: string }) => {
    if (!pending) return;
    if (pending.kind === "flag") {
      await api(`/api/platform/flags/${encodeURIComponent(pending.flag.key)}`, { method: "PATCH", body: { enabled: pending.value, reason } });
      toast("good", `${pending.flag.label} is now ${pending.value ? "on" : "off"}.`);
    } else {
      const body =
        pending.kind === "registrations"
          ? { registrationsOpen: pending.value }
          : pending.kind === "maintenance"
            ? { maintenanceMode: pending.value, ...(pending.value && message !== null ? { maintenanceMessage: message } : {}) }
            : { maintenanceMessage: pending.value };
      await api("/api/platform", { method: "PATCH", body: { ...body, reason } });
      toast(
        "good",
        pending.kind === "registrations"
          ? `Registrations ${pending.value ? "opened" : "closed"}.`
          : pending.kind === "maintenance"
            ? `Maintenance mode ${pending.value ? "on" : "off"}.`
            : "Maintenance message saved.",
      );
      if (pending.kind !== "registrations") setMessage(null);
    }
    await mutate();
  };

  const modal = (() => {
    if (!pending || !data) return { title: "", description: "", confirm: "", danger: false };
    const delay = `It reaches the app within about ${data.cacheSeconds} seconds.`;
    switch (pending.kind) {
      case "registrations":
        return pending.value
          ? { title: "Open registrations?", description: `New people can create TOGETHER accounts again. ${delay}`, confirm: "Open registrations", danger: false }
          : { title: "Close registrations?", description: `Sign-up is refused for new people. Existing members can still sign in. ${delay}`, confirm: "Close registrations", danger: true };
      case "maintenance":
        return pending.value
          ? { title: "Turn on maintenance mode?", description: `Members see the maintenance message and every write request is refused with 503 until you turn it off. Reading stays available. ${delay}`, confirm: "Turn on maintenance", danger: true }
          : { title: "Turn off maintenance mode?", description: `The app accepts changes again. ${delay}`, confirm: "Turn off maintenance", danger: false };
      case "message":
        return { title: "Save maintenance message?", description: "This text is shown to members while maintenance mode is on.", confirm: "Save message", danger: false };
      case "flag":
        return pending.value
          ? { title: `Turn on ${pending.flag.label}?`, description: `${pending.flag.effect} becomes available again. ${delay}`, confirm: "Turn on", danger: false }
          : { title: `Turn off ${pending.flag.label}?`, description: `${pending.flag.effect} is refused with 503 for every member. ${delay}`, confirm: "Turn off", danger: true };
    }
  })();

  if (error && !data) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data)
    return (
      <div className="stack" style={{ gap: 18 }}>
        <SkeletonStats />
        <div className="card">
          <SkeletonRows rows={8} />
        </div>
      </div>
    );

  const { settings, flags, health } = data;
  const offFlags = flags.filter((f) => !f.enabled).length;
  const failingJobs = health.jobs.filter((j) => j.last_status === "failed").length;

  return (
    <>
      <Toolbar updatedAt={health.checkedAt} onRefresh={() => mutate()} />
      <div className="stack" style={{ gap: 18 }} data-testid="platform">
        {settings.maintenance_mode && (
          <div className="banner" role="status">
            <Construction size={16} />
            <span>Maintenance mode is on. Members can read but cannot change anything.</span>
          </div>
        )}
        <div className="grid grid-4">
          <Stat label="Registrations" icon={<UserPlus />} value={settings.registrations_open ? "Open" : "Closed"} foot={settings.updated_at ? `Changed ${ago(settings.updated_at)}` : "Default"} />
          <Stat label="Feature flags" icon={<Flag />} value={`${int(flags.length - offFlags)} / ${int(flags.length)}`} foot={offFlags ? `${int(offFlags)} switched off` : "All on"} />
          <Stat label="App errors (24 h)" icon={<Bug />} value={int(health.errors.last24h)} foot={`${int(health.errors.last7d)} in 7 days`} />
          <Stat label="Background jobs" icon={<Clock />} value={int(health.jobs.length)} foot={failingJobs ? `${int(failingJobs)} failed last run` : health.jobs.length ? "Last runs succeeded" : "None recorded yet"} />
        </div>

        <div className="grid grid-2">
          <Card title="Access" sub={`Changes reach the app within about ${data.cacheSeconds} s, no deploy needed.`}>
            <div className="health">
              <UserPlus size={16} className="status-off" aria-hidden />
              <span className="name">New registrations</span>
              <span className="detail row" style={{ gap: 10 }}>
                {settings.registrations_open ? <Badge tone="good">Open</Badge> : <Badge tone="warning">Closed</Badge>}
                <Switch label="New registrations" checked={settings.registrations_open} onChange={(v) => setPending({ kind: "registrations", value: v })} testId="toggle-registrations" />
              </span>
            </div>
            <div className="health">
              <Construction size={16} className="status-off" aria-hidden />
              <span className="name">Maintenance mode</span>
              <span className="detail row" style={{ gap: 10 }}>
                {settings.maintenance_mode ? <Badge tone="warning">On</Badge> : <Badge>Off</Badge>}
                <Switch label="Maintenance mode" checked={settings.maintenance_mode} onChange={(v) => setPending({ kind: "maintenance", value: v })} testId="toggle-maintenance" />
              </span>
            </div>
            <div style={{ paddingTop: 14 }}>
              <Field label="Maintenance message" htmlFor="maint-msg" hint={`${msg.length}/300 · shown to members while maintenance mode is on`}>
                <textarea id="maint-msg" className="textarea" maxLength={300} value={msg} onChange={(e) => setMessage(e.target.value)} placeholder="We're doing some maintenance. Back shortly." data-testid="maintenance-message" />
              </Field>
              <div className="row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
                {message !== null && message !== settings.maintenance_message && (
                  <button className="btn ghost sm" onClick={() => setMessage(null)}>
                    Discard
                  </button>
                )}
                <button className="btn sm" disabled={message === null || message === settings.maintenance_message} onClick={() => setPending({ kind: "message", value: msg })} data-testid="save-maintenance-message">
                  Save message
                </button>
              </div>
            </div>
          </Card>

          <Card title="Health" sub={`Checked ${ago(health.checkedAt)}`}>
            <div data-testid="health-checks">
              {CHECK_NAMES.map(([k, label]) => {
                const c = health.checks[k];
                return (
                  <div className="health" key={k} data-testid={`health-${k}`}>
                    <HealthIcon status={c.status} />
                    <span className="name">{label}</span>
                    <span className="detail">
                      {c.detail}
                      {"latencyMs" in c && typeof c.latencyMs === "number" ? ` · ${int(c.latencyMs)} ms` : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>

        <Card title="Feature flags" sub="Switching a flag off makes that part of the app answer 503 for every member. Flags are defined in a migration and cannot be added or removed here." pad={false}>
          <div className="table-wrap">
            <table className="table" data-testid="flags-table">
              <thead>
                <tr>
                  <th>Flag</th>
                  <th>What it controls</th>
                  <th>Last change</th>
                  <th style={{ textAlign: "right" }}>State</th>
                </tr>
              </thead>
              <tbody>
                {flags.map((f) => (
                  <tr key={f.key}>
                    <td>
                      <b>{f.label}</b>
                      <div className="faint mono" style={{ fontSize: 12 }}>
                        {f.key}
                      </div>
                    </td>
                    <td>
                      <div>{f.description}</div>
                      <div className="faint" style={{ fontSize: 12 }}>
                        {f.effect}
                      </div>
                    </td>
                    <td className="muted" title={date(f.updated_at, true)}>
                      {ago(f.updated_at)}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <span className="row" style={{ justifyContent: "flex-end", gap: 10 }}>
                        {f.enabled ? <Badge tone="good">On</Badge> : <Badge tone="warning">Off</Badge>}
                        <Switch label={f.label} checked={f.enabled} onChange={(v) => setPending({ kind: "flag", flag: f, value: v })} testId={`flag-${f.key}`} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="grid grid-main">
          <Card title="App errors" sub="Server errors captured by the TOGETHER app over the last 7 days (kept for 30 days)." pad={false}>
            {health.errors.items.length ? (
              <div className="table-wrap">
                <table className="table" data-testid="errors-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Request</th>
                      <th>Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {health.errors.items.map((e) => (
                      <tr key={e.id}>
                        <td className="muted" title={date(e.at, true)} style={{ whiteSpace: "nowrap" }}>
                          {ago(e.at)}
                        </td>
                        <td className="mono" style={{ fontSize: 12.5 }}>
                          {e.method ? `${e.method} ` : ""}
                          {e.path ?? e.route ?? "—"}
                        </td>
                        <td>
                          <div style={{ overflowWrap: "anywhere" }}>{e.message}</div>
                          {(e.code || e.type || e.digest) && (
                            <div className="faint mono" style={{ fontSize: 12 }}>
                              {[e.type, e.code, e.digest && `digest ${e.digest}`].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty icon={<Bug />} title="No errors captured" text="The app has not reported a server error in the last 7 days." />
            )}
          </Card>
          <Card title="Admin process">
            <KV
              rows={[
                ["Environment", health.process.environment === "production" ? <Badge tone="info">Production</Badge> : <Badge>Development</Badge>],
                ["Node.js", health.process.node],
                ["Uptime", uptime(health.process.uptimeSeconds)],
                ["Memory (RSS)", bytes(health.process.rssBytes)],
                ["Heap used", bytes(health.process.heapUsedBytes)],
                ["Build", <span className="mono" key="b">{health.process.build}</span>],
              ]}
            />
            <p className="faint" style={{ fontSize: 12, marginTop: 12 }}>
              <Cpu size={12} style={{ verticalAlign: -2 }} /> These figures are for this admin console. The TOGETHER app&apos;s status is the &quot;TOGETHER app&quot; health check.
            </p>
          </Card>
        </div>

        <Card title="Background jobs" sub="Recorded by the TOGETHER app each time a scheduled job runs." pad={false}>
          {health.jobs.length ? (
            <div className="table-wrap">
              <table className="table" data-testid="jobs-table">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Last result</th>
                    <th>Last run</th>
                    <th className="num">Duration</th>
                    <th className="num">Runs</th>
                    <th className="num">Failures</th>
                  </tr>
                </thead>
                <tbody>
                  {health.jobs.map((j) => (
                    <tr key={j.name}>
                      <td className="mono">{j.name}</td>
                      <td>
                        {j.last_status === "ok" ? (
                          <Badge tone="good">Succeeded</Badge>
                        ) : j.last_status === "failed" ? (
                          <Badge tone="critical" title={j.last_error ?? undefined} icon={<AlertTriangle size={12} />}>
                            Failed
                          </Badge>
                        ) : j.last_status === "running" ? (
                          <Badge tone="info">Running</Badge>
                        ) : (
                          <Badge>{j.last_status ?? "Never run"}</Badge>
                        )}
                        {j.last_status === "failed" && j.last_error && (
                          <div className="faint" style={{ fontSize: 12, marginTop: 4, overflowWrap: "anywhere" }}>
                            {j.last_error}
                          </div>
                        )}
                      </td>
                      <td className="muted" title={date(j.last_started_at, true)}>
                        {j.last_started_at ? ago(j.last_started_at) : "—"}
                      </td>
                      <td className="num">{j.last_duration_ms === null ? "—" : `${int(j.last_duration_ms)} ms`}</td>
                      <td className="num">{int(j.runs)}</td>
                      <td className="num">{int(j.failures)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<Clock />} title="No job runs recorded yet" text="Runs appear here after the TOGETHER app's maintenance job runs for the first time." />
          )}
        </Card>
      </div>

      <ActionModal open={!!pending} onClose={() => setPending(null)} title={modal.title} description={modal.description} confirmLabel={modal.confirm} tone={modal.danger ? "danger" : "primary"} onSubmit={submit} testId="modal-platform" />
    </>
  );
}
