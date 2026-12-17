import { ownerRoute, zUuid } from "@/server/http";
import { decideVerification, decisionBody, verificationHistory } from "@/server/services/verification";

export const GET = ownerRoute({}, async ({ params }) => verificationHistory(zUuid.parse(params.userId)));
export const POST = ownerRoute({ body: decisionBody, limit: 60 }, async ({ params, body, adminId, ip }) => decideVerification(zUuid.parse(params.userId), body, { adminId, ip }));
