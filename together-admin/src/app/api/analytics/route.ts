import { ownerRoute } from "@/server/http";
import { rangeQuery, resolveRange } from "@/server/services/range";
import { analytics } from "@/server/services/stats";

export const GET = ownerRoute({ query: rangeQuery }, async ({ query }) => analytics(await resolveRange(query)));
