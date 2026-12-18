import { ownerRoute } from "@/server/http";
import { placementInput, savePlacement } from "@/server/services/ads";

export const PUT = ownerRoute({ body: placementInput, limit: 30 }, async ({ params, body, adminId, ip }) => savePlacement(params.key, body, { adminId, ip }));
