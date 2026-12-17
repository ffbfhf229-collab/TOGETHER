import { redactSecrets } from "./redact.mjs";

/**
 * One place for unexpected server errors, from pages (instrumentation's
 * onRequestError) and from API routes (src/server/api.ts): each is written to
 * the log as one JSON line starting with [error-report] (Render → Logs, or
 * data/logs/app.log locally) and, if ERROR_WEBHOOK_URL is set, posted there.
 * Only the path, method, route, error message, error code and stack frames are
 * reported — never headers, cookies, request bodies or member data.
 */
export type ErrorContext = { path: string; method: string; route?: string; type?: string; digest?: string };

export async function reportError(err: unknown, ctx: ErrorContext) {
  const e = err instanceof Error ? err : null;
  const code = (err as { code?: unknown } | null)?.code;
  const frames = e?.stack?.split("\n").slice(1).map((l) => l.trim()) ?? [];
  const report = {
    at: new Date().toISOString(),
    level: "error",
    message: redactSecrets(e?.message ?? String(err)),
    code: typeof code === "string" ? redactSecrets(code) : undefined,
    digest: ctx.digest ? redactSecrets(ctx.digest) : undefined,
    path: redactSecrets(ctx.path.split("?")[0]),
    method: ctx.method,
    route: ctx.route ? redactSecrets(ctx.route) : undefined,
    type: ctx.type,
    // Production code is bundled, but the first frames still name the route and module.
    stack: redactSecrets(frames.slice(0, 6).join(" | ")) || undefined,
  };
  console.error("[error-report]", JSON.stringify(report));
  await storeForOwner(report);
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: "together", env: process.env.NODE_ENV, ...report, stack: redactSecrets(frames.slice(0, 12).join("\n")) }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Monitoring must never break the request; the log line above is enough.
  }
}

/**
 * Also keeps the report in public.system_errors (insert-only for this app), where
 * the owner sees it in TOGETHER ADMIN → Platform Control. At most 30 rows per
 * minute per process, so an error storm can't flood the database.
 */
let stored = { minute: 0, count: 0 };
async function storeForOwner(r: { message: string; code?: string; path: string; method: string; route?: string; type?: string; digest?: string; stack?: string }) {
  const minute = Math.floor(Date.now() / 60_000);
  if (stored.minute !== minute) stored = { minute, count: 0 };
  if (++stored.count > 30) return;
  try {
    const { asSystem } = await import("./db");
    await asSystem((tx) => tx`
      insert into public.system_errors (message, code, path, method, route, type, digest, stack)
      values (${r.message.slice(0, 1000)}, ${r.code ?? null}, ${r.path.slice(0, 300)}, ${r.method}, ${r.route ?? null},
              ${r.type ?? null}, ${r.digest ?? null}, ${r.stack?.slice(0, 2000) ?? null})`);
  } catch {
    // The log line is enough when the database itself is the problem.
  }
}
