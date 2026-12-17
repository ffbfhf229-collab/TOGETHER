import { ownerRoute } from "@/server/http";
import { adjustBalance, adjustInput } from "@/server/services/coins";

export const POST = ownerRoute({ body: adjustInput, limit: 20 }, async ({ body, adminId, ip }) => adjustBalance(body, { adminId, ip }));
