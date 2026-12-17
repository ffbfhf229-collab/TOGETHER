import { ownerRoute } from "@/server/http";
import { requestRollback, rollbackBody } from "@/server/services/deploy";

export const POST = ownerRoute({ body: rollbackBody, limit: 10 }, async ({ body, adminId, ip, ua }) => requestRollback(body, { adminId, ip, ua }));
