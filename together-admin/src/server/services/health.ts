import "server-only";
import { sql } from "../db";
import { config } from "../env";
import { stripeHealth } from "./stripe";
import { deployConfigured } from "./deploy";

export type Check = { status: "ok" | "degraded" | "error" | "not_configured"; detail: string; latencyMs?: number };

export async function dbHealth(): Promise<Check & { version?: string; sizeBytes?: number; connections?: number }> {
  const t0 = performance.now();
  try {
    const [r] = await sql()<{ version: string; size: string; connections: number }[]>`
      select current_setting('server_version') as version, pg_database_size(current_database())::text as size,
             (select count(*)::int from pg_stat_activity where datname = current_database()) as connections`;
    const latencyMs = Math.round(performance.now() - t0);
    return { status: latencyMs > 500 ? "degraded" : "ok", detail: `PostgreSQL ${r.version}`, latencyMs, version: r.version, sizeBytes: Number(r.size), connections: r.connections };
  } catch {
    // The driver's error text can name hosts and roles: keep it off the page.
    return { status: "error", detail: "The database did not answer.", latencyMs: Math.round(performance.now() - t0) };
  }
}

export async function mainAppHealth(): Promise<Check & { url: string | null }> {
  const base = config().mainAppUrl;
  if (!base) return { status: "not_configured", detail: "Set APP_URL or ADMIN_MAIN_APP_URL to check the app.", url: null };
  const url = new URL("/api/health", base).toString();
  const t0 = performance.now();
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(4000), redirect: "manual" });
    const latencyMs = Math.round(performance.now() - t0);
    const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    if (res.ok && body?.ok) return { status: latencyMs > 1500 ? "degraded" : "ok", detail: `HTTP ${res.status}`, latencyMs, url: base };
    return { status: "error", detail: `HTTP ${res.status}${body?.ok === false ? " (database unavailable)" : ""}`, latencyMs, url: base };
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    return { status: "error", detail: timeout ? "No answer within 4 seconds." : "Not reachable.", latencyMs: Math.round(performance.now() - t0), url: base };
  }
}

export function processInfo() {
  const m = process.memoryUsage();
  return {
    node: process.version,
    uptimeSeconds: Math.round(process.uptime()),
    rssBytes: m.rss,
    heapUsedBytes: m.heapUsed,
    build: config().buildId,
    environment: config().production ? "production" : "development",
  };
}

export async function recentErrors(limit = 50) {
  const s = sql();
  const [counts] = await s<{ day: number; week: number }[]>`
    select count(*) filter (where at > now() - interval '24 hours')::int as day, count(*)::int as week
    from public.system_errors where at > now() - interval '7 days'`;
  const items = await s<{ id: string; at: Date; message: string; code: string | null; path: string | null; method: string | null; route: string | null; type: string | null; digest: string | null }[]>`
    select id::text, at, message, code, path, method, route, type, digest from public.system_errors order by at desc limit ${limit}`;
  return { last24h: counts.day, last7d: counts.week, items };
}

export async function jobs() {
  return sql()<{ name: string; last_started_at: Date | null; last_finished_at: Date | null; last_status: string | null; last_error: string | null; last_duration_ms: number | null; runs: number; failures: number }[]>`
    select name, last_started_at, last_finished_at, last_status, last_error, last_duration_ms, runs::int, failures::int from public.job_runs order by name`;
}

/** Deletes captured app errors older than 30 days so the table stays small (called when the page loads). */
export async function pruneErrors() {
  await sql()`delete from public.system_errors where at < now() - interval '30 days'`;
}

export async function quickStatus() {
  const [db, app] = await Promise.all([dbHealth(), mainAppHealth()]);
  return { db, app };
}

export async function fullHealth() {
  await pruneErrors().catch(() => undefined);
  const [db, app, stripe, errors, jobList] = await Promise.all([dbHealth(), mainAppHealth(), stripeHealth(), recentErrors(), jobs()]);
  const deploy = deployConfigured();
  return {
    checks: {
      database: db,
      app,
      stripe,
      render: deploy.render ? ({ status: "ok", detail: "API key and service ID set." } as Check) : ({ status: "not_configured", detail: "RENDER_API_KEY and RENDER_SERVICE_ID are not set." } as Check),
      github: deploy.github ? ({ status: "ok", detail: `Repository ${deploy.repository}` } as Check) : ({ status: "not_configured", detail: "GITHUB_REPOSITORY is not set." } as Check),
    },
    process: processInfo(),
    errors,
    jobs: jobList,
    checkedAt: new Date().toISOString(),
  };
}
