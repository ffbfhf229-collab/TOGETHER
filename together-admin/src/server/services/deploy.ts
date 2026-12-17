import "server-only";
import { z } from "zod";
import { sql, tx } from "../db";
import { config } from "../env";
import { audit } from "../audit";
import { AdminError, conflict, notFound } from "../http";
import { requireStepUp } from "../auth/login";

/**
 * Source-code releases (type B). Code changes reach production only through
 * GitHub and the host's build pipeline (Render). This module reads their state
 * and, after a typed confirmation and the owner's password, asks Render to
 * deploy a commit that already exists in the repository or to roll back to an
 * earlier successful deploy. It never runs code sent from the dashboard, and a
 * deploy shows as live only when Render reports status "live".
 */

type Actor = { adminId: string; ip: string; ua: string };

export function deployConfigured() {
  const c = config();
  return { render: !!(c.render.apiKey && c.render.serviceId), github: !!c.github.repo, githubToken: !!c.github.token, repository: c.github.repo || null };
}

class ProviderError extends Error {
  constructor(
    public provider: "render" | "github",
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(provider: "render" | "github", path: string, init: RequestInit = {}): Promise<T> {
  const c = config();
  const base = provider === "render" ? c.render.apiBase : c.github.apiBase;
  const headers: Record<string, string> = { accept: provider === "github" ? "application/vnd.github+json" : "application/json" };
  if (provider === "render") headers.authorization = `Bearer ${c.render.apiKey}`;
  if (provider === "github") {
    headers["x-github-api-version"] = "2022-11-28";
    headers["user-agent"] = "together-admin";
    if (c.github.token) headers.authorization = `Bearer ${c.github.token}`;
  }
  if (init.body) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, { ...init, headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ProviderError(provider, 0, `${provider === "render" ? "Render" : "GitHub"} could not be reached.`);
  }
  if (!res.ok) {
    const label = provider === "render" ? "Render" : "GitHub";
    const msg =
      res.status === 401 ? `${label} rejected the API token.` :
      res.status === 403 ? `${label} refused the request (missing permission or rate limit).` :
      res.status === 404 ? `${label} could not find it (check the service ID / repository).` :
      res.status === 429 ? `${label} rate limit reached; try again in a minute.` :
      `${label} returned HTTP ${res.status}.`;
    throw new ProviderError(provider, res.status, msg);
  }
  return (await res.json()) as T;
}

// Render shapes (only the fields used here)
type RenderDeploy = {
  id: string;
  status: string;
  trigger?: string;
  commit?: { id?: string; message?: string; createdAt?: string } | null;
  createdAt?: string;
  updatedAt?: string;
  finishedAt?: string | null;
};
type RenderService = { id: string; name: string; branch?: string; repo?: string; autoDeploy?: string; serviceDetails?: { url?: string }; dashboardUrl?: string; suspended?: string };

export const RENDER_FINAL_OK = "live";
const RENDER_FAILED = new Set(["build_failed", "update_failed", "pre_deploy_failed", "canceled"]);
const RENDER_RUNNING = new Set(["created", "queued", "build_in_progress", "update_in_progress", "pre_deploy_in_progress"]);

export function classifyRenderStatus(status: string): "live" | "running" | "failed" | "superseded" | "unknown" {
  if (status === "live") return "live";
  if (RENDER_RUNNING.has(status)) return "running";
  if (RENDER_FAILED.has(status)) return "failed";
  if (status === "deactivated") return "superseded";
  return "unknown";
}

function mapDeploy(d: RenderDeploy) {
  return {
    id: d.id,
    status: d.status,
    state: classifyRenderStatus(d.status),
    trigger: d.trigger ?? null,
    commit: d.commit?.id ?? null,
    commitMessage: d.commit?.message?.split("\n")[0]?.slice(0, 200) ?? null,
    createdAt: d.createdAt ?? null,
    finishedAt: d.finishedAt ?? null,
  };
}

async function renderDeploys() {
  const { serviceId } = config().render;
  const [service, list] = await Promise.all([
    call<RenderService>("render", `/services/${encodeURIComponent(serviceId)}`),
    call<({ deploy: RenderDeploy } | RenderDeploy)[]>("render", `/services/${encodeURIComponent(serviceId)}/deploys?limit=20`),
  ]);
  const deploys = list.map((x) => mapDeploy("deploy" in x ? x.deploy : x));
  const current = deploys.find((d) => d.state === "live") ?? null;
  const currentIdx = current ? deploys.indexOf(current) : -1;
  const previous = deploys.slice(currentIdx + 1).find((d) => d.state === "superseded") ?? null;
  return {
    service: { id: service.id, name: service.name, branch: service.branch ?? null, autoDeploy: service.autoDeploy ?? null, url: service.serviceDetails?.url ?? null, suspended: service.suspended ?? null },
    deploys,
    current,
    previous,
    inProgress: deploys.find((d) => d.state === "running") ?? null,
    rollbackTargets: deploys.filter((d) => d.state === "superseded").slice(0, 10),
  };
}

type GhRun = { id: number; name: string; display_title?: string; head_branch: string; head_sha: string; status: string; conclusion: string | null; html_url: string; created_at: string; updated_at: string; event: string };
type GhJob = { name: string; conclusion: string | null; html_url?: string; steps?: { name: string; conclusion: string | null }[] };
type GhCommit = { sha: string; html_url: string; commit: { message: string; author?: { name?: string; date?: string } } };

async function github(branch: string | null) {
  const repo = config().github.repo;
  const ref = branch ? `&branch=${encodeURIComponent(branch)}` : "";
  const [runs, commits] = await Promise.all([
    call<{ workflow_runs: GhRun[] }>("github", `/repos/${repo}/actions/runs?per_page=10${ref}`),
    call<GhCommit[]>("github", `/repos/${repo}/commits?per_page=10${branch ? `&sha=${encodeURIComponent(branch)}` : ""}`),
  ]);
  const failed = runs.workflow_runs.find((r) => r.conclusion === "failure");
  let buildErrors: { run: number; job: string; step: string | null; url: string | null }[] = [];
  if (failed) {
    const jobs = await call<{ jobs: GhJob[] }>("github", `/repos/${repo}/actions/runs/${failed.id}/jobs`).catch(() => ({ jobs: [] as GhJob[] }));
    buildErrors = jobs.jobs
      .filter((j) => j.conclusion === "failure")
      .map((j) => ({ run: failed.id, job: j.name, step: j.steps?.find((s) => s.conclusion === "failure")?.name ?? null, url: j.html_url ?? null }));
  }
  return {
    repository: repo,
    runs: runs.workflow_runs.map((r) => ({ id: r.id, name: r.name, title: r.display_title ?? null, branch: r.head_branch, sha: r.head_sha, status: r.status, conclusion: r.conclusion, url: r.html_url, event: r.event, createdAt: r.created_at, updatedAt: r.updated_at })),
    commits: commits.map((c) => ({ sha: c.sha, message: c.commit.message.split("\n")[0].slice(0, 200), author: c.commit.author?.name ?? null, date: c.commit.author?.date ?? null, url: c.html_url })),
    buildErrors,
  };
}

/** Our own record of requests made from the dashboard, refreshed from Render. */
async function syncRecorded(renderList: ReturnType<typeof mapDeploy>[]) {
  const byId = new Map(renderList.map((d) => [d.id, d]));
  const open = await sql()<{ id: string; provider_deploy_id: string | null; status: string }[]>`
    select id, provider_deploy_id, status from owner_admin.deployments where finished_at is null and provider_deploy_id is not null`;
  for (const row of open) {
    const d = row.provider_deploy_id ? byId.get(row.provider_deploy_id) : undefined;
    if (!d || d.status === row.status) continue;
    const done = d.state !== "running" && d.state !== "unknown";
    await sql()`update owner_admin.deployments set status = ${d.status}, updated_at = now(),
                finished_at = ${done ? (d.finishedAt ? new Date(d.finishedAt) : new Date()) : null} where id = ${row.id}`;
  }
}

export async function deployOverview() {
  const conf = deployConfigured();
  let renderError: string | null = null;
  let githubError: string | null = null;
  const render = conf.render
    ? await renderDeploys().catch((e) => {
        renderError = e instanceof ProviderError ? e.message : "Render could not be read.";
        return null;
      })
    : null;
  const gh = conf.github
    ? await github(render?.service.branch ?? null).catch((e) => {
        githubError = e instanceof ProviderError ? e.message : "GitHub could not be read.";
        return null;
      })
    : null;
  if (render) await syncRecorded(render.deploys).catch(() => undefined);
  const history = await sql()<{ id: string; provider: string; provider_deploy_id: string | null; kind: string; commit_sha: string | null; release_id: string | null; status: string; error: string | null; requested_at: Date; finished_at: Date | null; version: string | null }[]>`
    select d.id, d.provider, d.provider_deploy_id, d.kind, d.commit_sha, d.release_id, d.status, d.error, d.requested_at, d.finished_at, r.version
    from owner_admin.deployments d left join public.app_releases r on r.id = d.release_id order by d.requested_at desc limit 50`;
  return {
    configured: conf,
    build: config().buildId || null,
    render,
    renderError,
    github: gh,
    githubError,
    history: history.map((h) => ({ ...h, state: classifyRenderStatus(h.status) })),
    checkedAt: new Date().toISOString(),
  };
}

export const DEPLOY_CONFIRM = "DEPLOY";
export const ROLLBACK_CONFIRM = "ROLLBACK";

export const deployBody = z
  .object({
    commit: z.string().trim().toLowerCase().regex(/^[0-9a-f]{7,40}$/, "Use a commit SHA (7–40 hex characters).").optional(),
    releaseId: z.uuid().optional(),
    confirm: z.string(),
    password: z.string().min(1, "Enter your password.").max(200),
    reason: z.string().trim().min(3, "Give a reason (at least 3 characters).").max(1000),
  })
  .strict();

export const rollbackBody = z
  .object({
    deployId: z.string().trim().regex(/^dep-[a-z0-9]{10,40}$/, "Invalid deploy ID."),
    confirm: z.string(),
    password: z.string().min(1, "Enter your password.").max(200),
    reason: z.string().trim().min(3, "Give a reason (at least 3 characters).").max(1000),
  })
  .strict();

function requireRender() {
  if (!deployConfigured().render) throw new AdminError(503, "not_configured", "Deploys need RENDER_API_KEY and RENDER_SERVICE_ID on the admin server.");
}

async function record(kind: "deploy" | "rollback", d: { providerId: string | null; commit: string | null; releaseId: string | null; status: string; error: string | null }, actor: Actor, reason: string, extra: Record<string, unknown>) {
  return tx(async (t) => {
    const [row] = await t<{ id: string }[]>`
      insert into owner_admin.deployments (kind, provider_deploy_id, commit_sha, release_id, status, error, finished_at)
      values (${kind}, ${d.providerId}, ${d.commit}, ${d.releaseId}, ${d.status}, ${d.error}, ${d.error ? new Date() : null}) returning id`;
    await audit(t, {
      adminId: actor.adminId,
      action: d.error ? `${kind}.request_failed` : `${kind}.requested`,
      targetType: "deployment",
      targetId: row.id,
      reason,
      metadata: { providerDeployId: d.providerId, commit: d.commit, releaseId: d.releaseId, providerStatus: d.status, error: d.error, ...extra },
      ip: actor.ip,
    });
    return row.id;
  });
}

export async function requestDeploy(body: z.infer<typeof deployBody>, actor: Actor) {
  requireRender();
  if (body.confirm !== DEPLOY_CONFIRM) throw new AdminError(400, "confirm_mismatch", `Type ${DEPLOY_CONFIRM} to confirm.`, { confirm: "Does not match" });
  await requireStepUp(body.password, { ip: actor.ip, ua: actor.ua });
  if (body.releaseId) {
    const [r] = await sql()<{ kind: string }[]>`select kind from public.app_releases where id = ${body.releaseId}`;
    if (!r) throw notFound("That release does not exist.");
  }
  const { serviceId } = config().render;
  // One deploy at a time.
  const state = await renderDeploys().catch((e) => {
    throw new AdminError(502, "provider_error", e instanceof ProviderError ? e.message : "Render could not be read.");
  });
  if (state.inProgress) throw conflict(`Deploy ${state.inProgress.id} is still ${state.inProgress.status.replace(/_/g, " ")}. Wait until it finishes.`, "deploy_running");
  // The commit must exist in the repository (when GitHub is configured).
  if (body.commit && deployConfigured().github) {
    await call("github", `/repos/${config().github.repo}/commits/${body.commit}`).catch((e) => {
      throw new AdminError(400, "unknown_commit", e instanceof ProviderError && e.status === 404 ? "That commit is not in the repository." : "GitHub could not confirm the commit.", { commit: "Not found" });
    });
  }
  try {
    const d = await call<RenderDeploy>("render", `/services/${encodeURIComponent(serviceId)}/deploys`, {
      method: "POST",
      body: JSON.stringify({ clearCache: "do_not_clear", ...(body.commit ? { commitId: body.commit } : {}) }),
    });
    const id = await record("deploy", { providerId: d.id, commit: d.commit?.id ?? body.commit ?? null, releaseId: body.releaseId ?? null, status: d.status, error: null }, actor, body.reason, { service: state.service.name });
    return { id, providerDeployId: d.id, status: d.status, state: classifyRenderStatus(d.status) };
  } catch (e) {
    const msg = e instanceof ProviderError ? e.message : "Render did not accept the deploy.";
    await record("deploy", { providerId: null, commit: body.commit ?? null, releaseId: body.releaseId ?? null, status: "request_failed", error: msg }, actor, body.reason, {});
    throw new AdminError(502, "provider_error", msg);
  }
}

export async function requestRollback(body: z.infer<typeof rollbackBody>, actor: Actor) {
  requireRender();
  if (body.confirm !== ROLLBACK_CONFIRM) throw new AdminError(400, "confirm_mismatch", `Type ${ROLLBACK_CONFIRM} to confirm.`, { confirm: "Does not match" });
  await requireStepUp(body.password, { ip: actor.ip, ua: actor.ua });
  const { serviceId } = config().render;
  const state = await renderDeploys().catch((e) => {
    throw new AdminError(502, "provider_error", e instanceof ProviderError ? e.message : "Render could not be read.");
  });
  const target = state.rollbackTargets.find((d) => d.id === body.deployId);
  if (!target) throw new AdminError(400, "not_rollback_target", "Only an earlier successful deploy of this service can be restored.", { deployId: "Not available" });
  if (state.inProgress) throw conflict(`Deploy ${state.inProgress.id} is still running. Wait until it finishes.`, "deploy_running");
  try {
    const d = await call<RenderDeploy>("render", `/services/${encodeURIComponent(serviceId)}/rollback`, { method: "POST", body: JSON.stringify({ deployId: body.deployId }) });
    const id = await record("rollback", { providerId: d.id, commit: d.commit?.id ?? target.commit, releaseId: null, status: d.status, error: null }, actor, body.reason, { rollbackTo: body.deployId });
    return { id, providerDeployId: d.id, status: d.status, state: classifyRenderStatus(d.status) };
  } catch (e) {
    const msg = e instanceof ProviderError ? e.message : "Render did not accept the rollback.";
    await record("rollback", { providerId: null, commit: target.commit, releaseId: null, status: "request_failed", error: msg }, actor, body.reason, { rollbackTo: body.deployId });
    throw new AdminError(502, "provider_error", msg);
  }
}
