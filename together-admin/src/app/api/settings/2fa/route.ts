import { ownerRoute } from "@/server/http";
import { startTwoFactor, twoFactorStartBody } from "@/server/services/settings";

export const POST = ownerRoute({ body: twoFactorStartBody, limit: 10 }, async ({ body, session, adminId, ip, ua }) => startTwoFactor(body, { adminId, ip, ua, sessionId: session.id }));
