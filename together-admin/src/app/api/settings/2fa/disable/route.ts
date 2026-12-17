import { ownerRoute } from "@/server/http";
import { disableTwoFactor, twoFactorDisableBody } from "@/server/services/settings";

export const POST = ownerRoute({ body: twoFactorDisableBody, limit: 10 }, async ({ body, session, adminId, ip, ua }) => disableTwoFactor(body, { adminId, ip, ua, sessionId: session.id }));
