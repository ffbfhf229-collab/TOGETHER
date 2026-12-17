import { ownerRoute } from "@/server/http";
import { listPurchases, purchaseQuery } from "@/server/services/coins";

export const GET = ownerRoute({ query: purchaseQuery }, async ({ query }) => listPurchases(query));
