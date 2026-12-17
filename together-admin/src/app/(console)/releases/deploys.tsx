"use client";
import { useState } from "react";
import { AlertTriangle, ExternalLink, GitCommitHorizontal, History, Rocket, RotateCcw, ShieldAlert } from "lucide-react";
import { ago, api, date, useApi } from "@/lib/client";
import type { Deploys as DeployData, Release } from "@/lib/types";
import { ActionModal, Badge, Card, Empty, ErrorState, Field, SkeletonRows, useToast, type Tone } from "@/components/ui";
import { KV, Toolbar } from "@/components/page-tools";

type RenderDeploy = NonNullable<DeployData["render"]>["deploys"][number];

const STATE: Record<string, [Tone, string]> = {
  live: ["good", "Live"],
  running: ["info", "In progress"],
  failed: ["critical", "Failed"],
  superseded: ["neutral", "Previous"],
  unknown: ["neutral", "Unknown"],
};

export function DeployState({ state, status }: { state: string; status: string }) {
  if (status === "request_failed") return <Badge tone="critical">Request failed</Badge>;
  const [tone, label] = STATE[state] ?? ["neutral", status];
  return (
    <Badge tone={tone} title={`Render status: ${status.replace(/_/g, " ")}`}>
      {state === "running" ? status.replace(/_/g, " ") : label}
    </Badge>
  );
}

const sha = (s: string | null | undefined) => (s ? s.slice(0, 7) : "—");

function CiBadge({ status, conclusion }: { status: string; conclusion: string | null }) {
  if (status !== "completed") return <Badge tone="info">{status.replace(/_/g, " ")}</Badge>;
  if (conclusion === "success") return <Badge tone="good">Passed</Badge>;
  if (conclusion === "failure" || conclusion === "timed_out") return <Badge tone="critical">Failed</Badge>;
  return <Badge>{conclusion ?? "—"}</Badge>;
}

function DeployCell({ d, label }: { d: RenderDeploy | null; label: string }) {
  return (
    <div className="stat" style={{ minHeight: 0 }}>
      <div className="stat-label">{label}</div>
      {d ? (
        <>
          <div className="row" style={{ gap: 8, marginTop: 6 }}>
            <span className="mono" style={{ fontSize: 18, fontWeight: 600 }}>
              {sha(d.commit)}
            </span>
            <DeployState state={d.state} status={d.status} />
          </div>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 6, overflowWrap: "anywhere" }}>
            {d.commitMessage ?? "No commit message"}
          </div>
          <div className="faint" style={{ fontSize: 12, marginTop: 4 }} title={date(d.finishedAt ?? d.createdAt, true)}>
            {d.finishedAt ? `Finished ${ago(d.finishedAt)}` : d.createdAt ? `Started ${ago(d.createdAt)}` : ""}
          </div>
        </>
      ) : (
        <div className="faint" style={{ marginTop: 8 }}>
          None
        </div>
      )}
    </div>
  );
}

export function Deploys() {
  const { data, error, mutate } = useApi<DeployData>("/api/deploys", {
    refreshInterval: (d?: DeployData) => (d?.render?.inProgress || d?.history.some((h) => h.state === "running") ? 10_000 : 0),
  });
  const { data: releases } = useApi<{ items: Release[] }>("/api/releases");
  const [deploying, setDeploying] = useState<{ commit: string } | null>(null);
  const [rollback, setRollback] = useState<RenderDeploy | null>(null);
  const toast = useToast();

  if (error && !data) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data)
    return (
      <div className="card">
        <SkeletonRows rows={8} />
      </div>
    );

  const { render, github, configured } = data;
  const busy = !!render?.inProgress;
  const sourceReleases = releases?.items.filter((r) => r.kind === "source") ?? [];

  return (
    <>
      <Toolbar updatedAt={data.checkedAt} onRefresh={() => mutate()}>
        <button
          className="btn primary sm"
          disabled={!configured.render || busy}
          title={!configured.render ? "Render is not configured" : busy ? "A deploy is already in progress" : undefined}
          onClick={() => setDeploying({ commit: "" })}
          data-testid="start-deploy"
        >
          <Rocket size={14} /> Deploy…
        </button>
      </Toolbar>

      <div className="stack" style={{ gap: 18 }} data-testid="deploys">
        <div className="banner" role="note">
          <ShieldAlert size={16} />
          <span>
            Deploys build code that is already in the repository. This console never runs code typed into it. A deploy counts as done only when Render reports it <b>live</b>.
          </span>
        </div>
        {data.renderError && (
          <div className="banner" role="alert">
            <AlertTriangle size={16} />
            <span>Render could not be read: {data.renderError}</span>
          </div>
        )}
        {data.githubError && (
          <div className="banner" role="alert">
            <AlertTriangle size={16} />
            <span>GitHub could not be read: {data.githubError}</span>
          </div>
        )}

        {!configured.render ? (
          <Card title="Render">
            <Empty
              icon={<Rocket />}
              title="Deploys are not configured"
              text={
                <>
                  Set <code>RENDER_API_KEY</code> and <code>RENDER_SERVICE_ID</code> on the admin server to see deploy status and start deploys or rollbacks. Add <code>GITHUB_REPOSITORY</code> (and <code>GITHUB_TOKEN</code> for a private repository) to see CI runs and commits.
                </>
              }
            />
          </Card>
        ) : render ? (
          <>
            <div className="grid grid-3">
              <DeployCell d={render.current} label="Current version (live)" />
              <DeployCell d={render.previous} label="Previous version" />
              <DeployCell d={render.inProgress} label="In progress" />
            </div>
            <div className="grid grid-main">
              <Card title="Render deploys" sub="The 20 most recent deploys of the service, as Render reports them." pad={false}>
                <div className="table-wrap">
                  <table className="table" data-testid="render-deploys">
                    <thead>
                      <tr>
                        <th>Commit</th>
                        <th>Status</th>
                        <th>Trigger</th>
                        <th>Started</th>
                        <th>Finished</th>
                        <th style={{ textAlign: "right" }} aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {render.deploys.map((d) => (
                        <tr key={d.id}>
                          <td>
                            <span className="mono">{sha(d.commit)}</span>
                            <div className="faint" style={{ fontSize: 12, maxWidth: 320, overflowWrap: "anywhere" }}>
                              {d.commitMessage}
                            </div>
                          </td>
                          <td>
                            <DeployState state={d.state} status={d.status} />
                          </td>
                          <td className="muted">{d.trigger?.replace(/_/g, " ") ?? "—"}</td>
                          <td className="muted" title={date(d.createdAt, true)}>
                            {d.createdAt ? ago(d.createdAt) : "—"}
                          </td>
                          <td className="muted" title={date(d.finishedAt, true)}>
                            {d.finishedAt ? ago(d.finishedAt) : "—"}
                          </td>
                          <td style={{ textAlign: "right" }}>
                            {render.rollbackTargets.some((t) => t.id === d.id) && (
                              <button className="btn ghost sm" disabled={busy} onClick={() => setRollback(d)} data-testid="rollback">
                                <RotateCcw size={13} /> Roll back
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
              <Card title="Service">
                <KV
                  rows={[
                    ["Name", render.service.name],
                    ["Branch", render.service.branch ?? "—"],
                    ["Auto-deploy", render.service.autoDeploy ?? "—"],
                    ["Suspended", render.service.suspended ?? "—"],
                    [
                      "URL",
                      render.service.url ? (
                        <a href={render.service.url} target="_blank" rel="noreferrer noopener" key="u">
                          {render.service.url.replace(/^https?:\/\//, "")} <ExternalLink size={12} />
                        </a>
                      ) : (
                        "—"
                      ),
                    ],
                    ["Admin build", <span className="mono" key="b">{data.build ?? "—"}</span>],
                  ]}
                />
              </Card>
            </div>
          </>
        ) : null}

        {github && (
          <div className="grid grid-2">
            <Card title="CI runs" sub={github.repository} pad={false}>
              {github.buildErrors.length > 0 && (
                <div style={{ padding: "0 20px 12px" }} data-testid="build-errors">
                  <div className="login-msg" role="status">
                    <AlertTriangle size={15} />
                    <span>
                      Latest failed run:{" "}
                      {github.buildErrors.map((e, i) => (
                        <span key={i}>
                          {i > 0 && "; "}
                          {e.url ? (
                            <a href={e.url} target="_blank" rel="noreferrer noopener">
                              {e.job}
                            </a>
                          ) : (
                            e.job
                          )}
                          {e.step ? ` → ${e.step}` : ""}
                        </span>
                      ))}
                    </span>
                  </div>
                </div>
              )}
              {github.runs.length ? (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Workflow</th>
                        <th>Commit</th>
                        <th>Result</th>
                        <th>When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {github.runs.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <a href={r.url} target="_blank" rel="noreferrer noopener">
                              {r.name}
                            </a>
                            <div className="faint" style={{ fontSize: 12 }}>
                              {r.title ?? r.event} · {r.branch}
                            </div>
                          </td>
                          <td className="mono">{sha(r.sha)}</td>
                          <td>
                            <CiBadge status={r.status} conclusion={r.conclusion} />
                          </td>
                          <td className="muted" title={date(r.createdAt, true)}>
                            {ago(r.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty title="No workflow runs" />
              )}
            </Card>
            <Card title="Recent commits" sub={render?.service.branch ? `Branch ${render.service.branch}` : github.repository} pad={false}>
              {github.commits.length ? (
                <ul className="feed" style={{ padding: "0 20px" }}>
                  {github.commits.map((c) => (
                    <li key={c.sha}>
                      <span className="ico">
                        <GitCommitHorizontal size={14} />
                      </span>
                      <div className="body">
                        <b>
                          <a href={c.url} target="_blank" rel="noreferrer noopener" className="mono">
                            {sha(c.sha)}
                          </a>{" "}
                          {c.message}
                        </b>
                        <p>
                          {c.author ?? "Unknown"} · {c.date ? ago(c.date) : ""}
                        </p>
                      </div>
                      {configured.render && (
                        <button className="btn ghost sm" disabled={busy} onClick={() => setDeploying({ commit: c.sha })} title="Deploy this commit">
                          <Rocket size={13} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No commits" />
              )}
            </Card>
          </div>
        )}

        <Card title="Requests from this console" sub="Every deploy and rollback started here, with the status Render last reported." pad={false}>
          {data.history.length ? (
            <div className="table-wrap">
              <table className="table" data-testid="deploy-history">
                <thead>
                  <tr>
                    <th>Requested</th>
                    <th>Kind</th>
                    <th>Commit</th>
                    <th>Release</th>
                    <th>Status</th>
                    <th>Finished</th>
                  </tr>
                </thead>
                <tbody>
                  {data.history.map((h) => (
                    <tr key={h.id}>
                      <td className="muted" title={date(h.requested_at, true)}>
                        {ago(h.requested_at)}
                      </td>
                      <td>{h.kind === "rollback" ? "Rollback" : "Deploy"}</td>
                      <td className="mono">{sha(h.commit_sha)}</td>
                      <td className="mono">{h.version ?? "—"}</td>
                      <td>
                        <DeployState state={h.state} status={h.status} />
                        {h.error && (
                          <div className="faint" style={{ fontSize: 12, marginTop: 4, overflowWrap: "anywhere" }}>
                            {h.error}
                          </div>
                        )}
                      </td>
                      <td className="muted" title={date(h.finished_at, true)}>
                        {h.finished_at ? ago(h.finished_at) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<History />} title="No requests yet" text="Deploys and rollbacks you start here are listed with their provider status." />
          )}
        </Card>
      </div>

      <ActionModal
        open={!!deploying}
        onClose={() => setDeploying(null)}
        title="Start a deploy?"
        description="Render builds and deploys the chosen commit (or the latest commit on the service's branch). Members may see a short restart. Your password is checked again."
        confirmLabel="Deploy"
        tone="danger"
        testId="modal-deploy"
        extra={(f, set, errors) => (
          <>
            <Field label="Commit (optional)" htmlFor="dep-commit" hint="Leave empty for the latest commit on the branch" error={errors.commit}>
              <input id="dep-commit" className="input mono" autoComplete="off" value={f.commit ?? deploying?.commit ?? ""} onChange={(e) => set("commit", e.target.value)} placeholder="a1b2c3d" />
            </Field>
            {sourceReleases.length > 0 && (
              <Field label="Release (optional)" htmlFor="dep-release" error={errors.releaseId}>
                <select id="dep-release" className="select" value={f.releaseId ?? ""} onChange={(e) => set("releaseId", e.target.value)}>
                  <option value="">None</option>
                  {sourceReleases.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.version} · {r.title}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Type DEPLOY to confirm" htmlFor="dep-confirm" error={errors.confirm}>
              <input id="dep-confirm" className="input mono" autoComplete="off" value={f.confirm ?? ""} onChange={(e) => set("confirm", e.target.value)} data-testid="deploy-confirm" />
            </Field>
            <Field label="Your password" htmlFor="dep-pw" error={errors.password}>
              <input id="dep-pw" className="input" type="password" autoComplete="current-password" value={f.password ?? ""} onChange={(e) => set("password", e.target.value)} data-testid="deploy-password" />
            </Field>
          </>
        )}
        onSubmit={async ({ reason, fields }) => {
          const commit = (fields.commit ?? deploying?.commit ?? "").trim();
          const res = await api<{ status: string }>("/api/deploys", {
            method: "POST",
            body: { confirm: fields.confirm ?? "", password: fields.password ?? "", reason, ...(commit ? { commit } : {}), ...(fields.releaseId ? { releaseId: fields.releaseId } : {}) },
          });
          toast("info", `Render accepted the request (status: ${res.status.replace(/_/g, " ")}). It is not live until Render says so.`);
          await mutate();
        }}
      />

      <ActionModal
        open={!!rollback}
        onClose={() => setRollback(null)}
        title={`Roll back to ${sha(rollback?.commit)}?`}
        description="Render redeploys this earlier successful build. Database migrations are not undone. Your password is checked again."
        confirmLabel="Roll back"
        tone="danger"
        testId="modal-rollback"
        extra={(f, set, errors) => (
          <>
            <Field label="Type ROLLBACK to confirm" htmlFor="rb-confirm" error={errors.confirm ?? errors.deployId}>
              <input id="rb-confirm" className="input mono" autoComplete="off" value={f.confirm ?? ""} onChange={(e) => set("confirm", e.target.value)} data-testid="rollback-confirm" />
            </Field>
            <Field label="Your password" htmlFor="rb-pw" error={errors.password}>
              <input id="rb-pw" className="input" type="password" autoComplete="current-password" value={f.password ?? ""} onChange={(e) => set("password", e.target.value)} data-testid="rollback-password" />
            </Field>
          </>
        )}
        onSubmit={async ({ reason, fields }) => {
          if (!rollback) return;
          const res = await api<{ status: string }>("/api/deploys/rollback", { method: "POST", body: { deployId: rollback.id, confirm: fields.confirm ?? "", password: fields.password ?? "", reason } });
          toast("info", `Render accepted the rollback (status: ${res.status.replace(/_/g, " ")}). It is not live until Render says so.`);
          await mutate();
        }}
      />
    </>
  );
}
