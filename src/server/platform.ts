import "server-only";
import { asSystem } from "./db";
import { ApiError } from "./errors";

/**
 * Platform switches set by the owner in TOGETHER ADMIN (together-admin/):
 * new registrations, maintenance mode, feature flags and announcements
 * (tables from db/migrations/0024_owner_admin.sql, read-only for this app).
 *
 * Read at most every PLATFORM_CACHE_MS (default 10 s) per server process, so a
 * change in the dashboard reaches every member within seconds without adding a
 * query to each request. If the tables can't be read (migration not applied
 * yet), everything stays open: the switches themselves never lock members out.
 */
export type Announcement = { id: string; title: string; body: string; level: "info" | "success" | "warning" | "critical"; publishedAt: string };
export type PlatformState = {
  registrationsOpen: boolean;
  maintenance: { on: boolean; message: string };
  flags: Record<string, { enabled: boolean; label: string }>;
  announcements: Announcement[];
};

const OPEN: PlatformState = { registrationsOpen: true, maintenance: { on: false, message: "" }, flags: {}, announcements: [] };

function ttl() {
  const n = Number(process.env.PLATFORM_CACHE_MS);
  return process.env.PLATFORM_CACHE_MS && Number.isFinite(n) && n >= 0 ? n : 10_000;
}

let cache: { at: number; state: PlatformState } | null = null;
let loading: Promise<PlatformState> | null = null;
let warned = false;

async function load(): Promise<PlatformState> {
  try {
    const state = await asSystem(async (tx) => {
      const [s] = await tx<{ registrations_open: boolean; maintenance_mode: boolean; maintenance_message: string }[]>`
        select registrations_open, maintenance_mode, maintenance_message from public.platform_settings where id = 1`;
      const flags = await tx<{ key: string; label: string; enabled: boolean }[]>`select key, label, enabled from public.feature_flags`;
      // Row Level Security only returns published, unexpired, unarchived announcements.
      const ann = await tx<{ id: string; title: string; body: string; level: Announcement["level"]; published_at: Date }[]>`
        select id, title, body, level, published_at from public.announcements order by published_at desc limit 3`;
      return {
        registrationsOpen: s?.registrations_open ?? true,
        maintenance: { on: s?.maintenance_mode ?? false, message: s?.maintenance_message ?? "" },
        flags: Object.fromEntries(flags.map((f) => [f.key, { enabled: f.enabled, label: f.label }])),
        announcements: ann.map((a) => ({ id: a.id, title: a.title, body: a.body, level: a.level, publishedAt: a.published_at.toISOString() })),
      } satisfies PlatformState;
    });
    cache = { at: Date.now(), state };
    return state;
  } catch (e) {
    if (!warned) {
      warned = true;
      console.warn(`[platform] settings unavailable, using defaults: ${e instanceof Error ? e.message : String(e)}`);
    }
    return cache?.state ?? OPEN;
  }
}

export async function platformState(): Promise<PlatformState> {
  if (cache && Date.now() - cache.at < ttl()) return cache.state;
  loading ??= load().finally(() => {
    loading = null;
  });
  return loading;
}

/** API routes a feature flag switches off (all methods unless listed; `exact` = this path only). */
const GATES: { flag: string; prefix: string; methods?: string[]; exact?: boolean }[] = [
  { flag: "assistant", prefix: "/api/assistant" },
  { flag: "planet", prefix: "/api/planet" },
  { flag: "calls", prefix: "/api/calls" },
  { flag: "calls", prefix: "/api/voice" },
  { flag: "events_create", prefix: "/api/events", exact: true, methods: ["POST"] },
  { flag: "communities_create", prefix: "/api/communities", exact: true, methods: ["POST"] },
  { flag: "clubs_create", prefix: "/api/clubs", exact: true, methods: ["POST"] },
  { flag: "premium_checkout", prefix: "/api/billing/checkout", methods: ["POST"] },
  { flag: "premium_checkout", prefix: "/api/billing/promote", methods: ["POST"] },
  { flag: "invites", prefix: "/api/invites", exact: true, methods: ["POST"] },
];

/** Writes that stay possible during maintenance (signing in and out). Stripe webhooks don't use handler() at all. */
const MAINTENANCE_EXEMPT = new Set(["/api/auth/login", "/api/auth/passkey-login", "/api/auth/logout"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function gateMatches(g: (typeof GATES)[number], method: string, path: string) {
  if (g.methods && !g.methods.includes(method)) return false;
  return g.exact ? path === g.prefix : path === g.prefix || path.startsWith(g.prefix + "/");
}

/** Called by handler() for every API request; reads that no flag covers cost nothing. */
export async function enforcePlatform(method: string, path: string) {
  const write = !SAFE_METHODS.has(method);
  const gates = GATES.filter((g) => gateMatches(g, method, path));
  if (!write && !gates.length) return;
  const state = await platformState();
  if (write && state.maintenance.on && !MAINTENANCE_EXEMPT.has(path)) {
    throw new ApiError(503, "maintenance", state.maintenance.message || "TOGETHER is undergoing maintenance. You can keep browsing; changes are paused for a few minutes.");
  }
  for (const g of gates) {
    const flag = state.flags[g.flag];
    if (flag && !flag.enabled) throw new ApiError(503, "feature_disabled", `${flag.label} is temporarily unavailable.`);
  }
}

/** Background job bookkeeping shown on the owner's Platform Control page. Never throws. */
export async function recordJobRun(name: string, startedAt: number, error: unknown) {
  const message = error ? (error instanceof Error ? error.message : String(error)).slice(0, 500) : null;
  try {
    await asSystem((tx) => tx`
      insert into public.job_runs (name, last_started_at, last_finished_at, last_status, last_error, last_duration_ms, runs, failures)
      values (${name}, ${new Date(startedAt)}, now(), ${error ? "failed" : "ok"}, ${message}, ${Date.now() - startedAt}, 1, ${error ? 1 : 0})
      on conflict (name) do update set
        last_started_at = excluded.last_started_at, last_finished_at = excluded.last_finished_at,
        last_status = excluded.last_status, last_error = excluded.last_error, last_duration_ms = excluded.last_duration_ms,
        runs = public.job_runs.runs + 1, failures = public.job_runs.failures + excluded.failures`);
  } catch {
    // Bookkeeping only (e.g. the table doesn't exist before migration 0024).
  }
}

export async function assertRegistrationsOpen() {
  const state = await platformState();
  if (!state.registrationsOpen) throw new ApiError(403, "registrations_closed", "New registrations are paused at the moment. Please try again later.");
}
