import { ownerRoute, zUuid } from "@/server/http";
import { reportBody, decideReport } from "@/server/services/moderation";
export const POST = ownerRoute({ body: reportBody, limit: 60 }, async ({ params, body, adminId, ip }) => decideReport(zUuid.parse(params.id), body, { adminId, ip }));
