import { ownerRoute } from "@/server/http";
import { profileBody, updateProfile } from "@/server/services/settings";

export const PATCH = ownerRoute({ body: profileBody, limit: 30 }, async ({ body, session, adminId, ip, ua }) => updateProfile(body, { adminId, ip, ua, sessionId: session.id }));
