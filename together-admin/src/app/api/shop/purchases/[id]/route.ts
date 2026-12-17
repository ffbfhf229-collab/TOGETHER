import { ownerRoute, zUuid } from "@/server/http";
import { refundInput, refundPurchase } from "@/server/services/coins";

/** Refund one purchase: Coins back, cosmetic removed. */
export const POST = ownerRoute({ body: refundInput, limit: 20 }, async ({ params, body, adminId, ip }) => refundPurchase(zUuid.parse(params.id), body.reason, { adminId, ip }));
