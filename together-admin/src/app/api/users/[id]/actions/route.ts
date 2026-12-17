import { ownerRoute, zUuid } from "@/server/http";
import { actionBody, moderateUser } from "@/server/services/moderation";

/** Warn, suspend, ban, unban or add a note. A reason is required and every action is logged. */
export const POST = ownerRoute({ body: actionBody, limit: 60 }, async ({ params, body, adminId, ip }) => moderateUser(zUuid.parse(params.id), body, { adminId, ip }));
