import { handler } from "@/server/api";
import { search, SEARCH_SORTS, type SearchSort } from "@/server/search";
import { badRequest } from "@/server/errors";
import { SEARCH_SCOPES, type SearchScope } from "@/lib/constants";

/**
 * Global search: GET /api/search?q=…&scope=all|people|activities|clubs|communities|events|posts|videos&interest=…&near=1&sort=relevance|newest|popular
 * Results follow the same privacy, age-group and visibility rules as browsing.
 */
export const GET = handler({ auth: "member", limit: "search" }, async ({ user, db, query }) => {
  const q = (query.get("q") ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const scope = (query.get("scope") ?? "all") as SearchScope;
  if (!SEARCH_SCOPES.includes(scope)) throw badRequest("Unknown search filter.", { scope: "Invalid" });
  const interest = query.get("interest") || null;
  if (interest !== null && !/^[a-z0-9_-]{1,40}$/.test(interest)) throw badRequest("Unknown topic.", { interest: "Invalid" });
  const nearMe = query.get("near") === "1";
  const sort = (query.get("sort") ?? "relevance") as SearchSort;
  if (!SEARCH_SORTS.includes(sort)) throw badRequest("Unknown sort order.", { sort: "Invalid" });
  return db((tx) => search(tx, user, { q, scope, interest, nearMe, sort }));
});
