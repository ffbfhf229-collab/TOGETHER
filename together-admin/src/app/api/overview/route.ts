import { ownerRoute } from "@/server/http";
import { rangeQuery, resolveRange } from "@/server/services/range";
import { overview } from "@/server/services/stats";

export const GET = ownerRoute({ query: rangeQuery }, async ({ query }) => overview(await resolveRange(query), query.refresh === "1"));
