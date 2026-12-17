import { ownerRoute } from "@/server/http";
import { listWallets, walletQuery } from "@/server/services/coins";

export const GET = ownerRoute({ query: walletQuery }, async ({ query }) => listWallets(query));
