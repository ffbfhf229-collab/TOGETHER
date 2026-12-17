import type { Instrumentation } from "next";

/**
 * Starts the background housekeeping loop once per server process
 * (expired sessions, finished promotions, plan expiry, verification-document
 * purge, voice-room cleanup).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.TOGETHER_DISABLE_MAINTENANCE === "1") return;
  const g = globalThis as unknown as { __togetherMaintenance?: NodeJS.Timeout };
  if (g.__togetherMaintenance) return;
  const { runMaintenance } = await import("./server/maintenance");
  const tick = () => void runMaintenance();
  setTimeout(tick, 15_000);
  g.__togetherMaintenance = setInterval(tick, 5 * 60_000);
  g.__togetherMaintenance.unref?.();
}

/**
 * Error monitoring hook: every unhandled server error (pages, route handlers,
 * server actions) goes to reportError (src/server/report.ts): one JSON log line
 * and, with ERROR_WEBHOOK_URL, a POST to that address (your own endpoint, a
 * Slack/Discord webhook proxy, an error tracker's ingest URL). API routes report
 * their unexpected errors the same way from src/server/api.ts.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { reportError } = await import("./server/report");
    await reportError(err, {
      path: request.path,
      method: request.method,
      route: context.routePath,
      type: context.routeType,
      digest: typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined,
    });
  } else {
    // Edge instrumentation cannot import the PostgreSQL/Node reporting module.
    // Keep an operational event without credentials, headers or query values.
    console.error("[error-report]", JSON.stringify({ runtime: "edge", method: request.method, route: context.routePath }));
  }
};
