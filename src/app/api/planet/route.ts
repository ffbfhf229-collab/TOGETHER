import { handler, requireGuardianConsent } from "@/server/api";
import { planetFiltersSchema } from "@/lib/validation";
import { pollSearch, startSearch, stopSearch } from "@/server/planet";

/** Current Planet state. Also the searcher's heartbeat: matching happens here. */
export const GET = handler({ auth: "member" }, async ({ user }) => pollSearch(user));

/** Start (or restart) a search with these filters, for up to 10 minutes. */
export const POST = handler({ auth: "member", body: planetFiltersSchema, limit: "planet" }, async ({ user, body }) => {
  requireGuardianConsent(user);
  return startSearch(user, body);
});

export const DELETE = handler({ auth: "member" }, async ({ user }) => {
  await stopSearch(user);
  return pollSearch(user);
});
