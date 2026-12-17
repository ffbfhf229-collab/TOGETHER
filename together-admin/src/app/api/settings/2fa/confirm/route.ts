import { ownerRoute } from "@/server/http";
import { confirmTwoFactor, twoFactorConfirmBody } from "@/server/services/settings";

export const POST = ownerRoute({ body: twoFactorConfirmBody, limit: 10 }, async ({ body, session, adminId, ip, ua }) => confirmTwoFactor(body, { adminId, ip, ua, sessionId: session.id }));
