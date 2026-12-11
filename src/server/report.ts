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
    message: e?.message ?? String(err),
    code: typeof code === "string" ? code : undefined,
    digest: ctx.digest,
    path: ctx.path.split("?")[0],
    method: ctx.method,
    route: ctx.route,
    type: ctx.type,
    // Production code is bundled, but the first frames still name the route and module.
    stack: frames.slice(0, 6).join(" | ") || undefined,
  };
  console.error("[error-report]", JSON.stringify(report));
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: "together", env: process.env.NODE_ENV, ...report, stack: frames.slice(0, 12).join("\n") }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Monitoring must never break the request; the log line above is enough.
  }
}
