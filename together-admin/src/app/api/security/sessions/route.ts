import { ownerRoute } from "@/server/http";
import { endSessions, sessionAction } from "@/server/services/security";

export const POST = ownerRoute({ body: sessionAction, limit: 30 }, async ({ body, session, adminId, ip, ua }) => endSessions(body, session, { adminId, ip, ua }));
