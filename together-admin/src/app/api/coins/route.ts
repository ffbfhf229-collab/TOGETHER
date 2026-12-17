import { ownerRoute } from "@/server/http";
import { rangeQuery, resolveRange } from "@/server/services/range";
import { coinsOverview } from "@/server/services/coins";

export const GET = ownerRoute({ query: rangeQuery }, async ({ query }) => coinsOverview(await resolveRange(query)));
