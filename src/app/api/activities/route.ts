import { handler } from "@/server/api";
import { listActivities } from "@/server/activities";
import { badRequest } from "@/server/errors";
import { ACTIVITY_SCOPES, ACTIVITY_WHEN, type ActivityScope, type ActivityWhen } from "@/lib/constants";

/**
 * GET /api/activities?scope=open|joined|hosting&category=<interest>|other&q=…&city=…&when=any|today|week|month&offset=…
 * Team posts the member is allowed to see, newest dates first.
 */
export const GET = handler({ auth: "member", limit: "search" }, async ({ user, db, query }) => {
  const scope = (query.get("scope") ?? "open") as ActivityScope;
  if (!ACTIVITY_SCOPES.includes(scope)) throw badRequest("Unknown list.", { scope: "Invalid" });
  const when = (query.get("when") ?? "any") as ActivityWhen;
  if (!ACTIVITY_WHEN.some((w) => w.v === when)) throw badRequest("Unknown time filter.", { when: "Invalid" });
  const category = query.get("category") || null;
  if (category !== null && !/^[a-z0-9_-]{1,40}$/.test(category)) throw badRequest("Unknown category.", { category: "Invalid" });
  const q = (query.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const offset = Math.max(0, Math.min(1000, Number(query.get("offset") ?? 0) || 0));
  const near = query.get("near") === "1";
  return db(async (tx) => {
    // "Near me" uses the city on the member's own profile; without one it matches nothing.
    let city = (query.get("city") ?? "").trim().slice(0, 80) || null;
    if (near) {
      const [me] = await tx<{ city: string | null }[]>`select city from public.profiles where user_id = ${user.id}`;
      if (!me?.city) return { items: [], nextOffset: null, city: null, needsCity: true };
      city = me.city;
    }
    const r = await listActivities(tx, user, { q, category, city, when, scope, offset, limit: 12 });
    return { ...r, city, needsCity: false };
  });
});
