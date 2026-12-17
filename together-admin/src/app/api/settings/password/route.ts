import { ownerRoute } from "@/server/http";
import { changePassword, passwordBody } from "@/server/services/settings";

export const POST = ownerRoute({ body: passwordBody, limit: 10 }, async ({ body, session, adminId, ip, ua }) => changePassword(body, { adminId, ip, ua, sessionId: session.id }));
