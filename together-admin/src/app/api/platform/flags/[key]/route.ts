import { ownerRoute } from "@/server/http";
import { flagBody, flagKey, updateFlag } from "@/server/services/platform";

export const PATCH = ownerRoute({ body: flagBody, limit: 60 }, async ({ params, body, adminId, ip }) => updateFlag(flagKey.parse(params.key), body, { adminId, ip }));
