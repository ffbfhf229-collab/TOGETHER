import { pool } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Liveness and database check for the host's health checks (Render:
 * healthCheckPath) and the local launcher. The reason for a failure goes to the
 * server log only: database error texts can name hosts and roles.
 */
export async function GET() {
  try {
    const [row] = await pool()`select 1 as ok`;
    return Response.json({ ok: row.ok === 1, time: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error(`[health] database check failed: ${e instanceof Error ? e.message : String(e)}`);
    return Response.json({ ok: false, error: "database unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
