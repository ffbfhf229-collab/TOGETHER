import { handler } from "@/server/api";
import { runMaintenance } from "@/server/maintenance";
import { asSystem } from "@/server/db";
import { audit } from "@/server/notify";
import { forbidden } from "@/server/errors";

/**
 * Runs the housekeeping loop now instead of waiting for the next 5-minute tick
 * (e.g. after downtime, so due event reminders go out at once). Every step is
 * idempotent. Administrators only; each run is recorded in the audit log.
 */
export const POST = handler({ auth: "staff" }, async ({ user }) => {
  if (user.role !== "admin") throw forbidden("Only administrators can run housekeeping.");
  await runMaintenance();
  await asSystem((tx) => audit(tx, user.id, "maintenance.run_manually"), user.id);
  return { ok: true };
});
