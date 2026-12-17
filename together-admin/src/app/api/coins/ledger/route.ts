import { ownerRoute } from "@/server/http";
import { ledgerQuery, listLedger } from "@/server/services/coins";

export const GET = ownerRoute({ query: ledgerQuery }, async ({ query }) => listLedger(query));
