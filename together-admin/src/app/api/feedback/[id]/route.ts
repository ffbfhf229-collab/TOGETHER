import { ownerRoute, zUuid } from "@/server/http";
import { actOnFeedback, feedbackAction, feedbackDetail } from "@/server/services/feedback";

export const GET = ownerRoute({}, async ({ params }) => feedbackDetail(zUuid.parse(params.id)));
export const POST = ownerRoute({ body: feedbackAction, limit: 40 }, async ({ params, body, adminId, ip }) => actOnFeedback(zUuid.parse(params.id), body, { adminId, ip }));
