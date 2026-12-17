import { ownerRoute, zUuid } from "@/server/http";
import { appealBody, decideAppeal } from "@/server/services/moderation";

export const POST = ownerRoute({ body: appealBody, limit: 60 }, async ({ params, body, adminId, ip }) => decideAppeal(zUuid.parse(params.id), body, { adminId, ip }));
