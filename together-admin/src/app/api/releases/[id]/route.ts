import { ownerRoute, zUuid } from "@/server/http";
import { releaseUpdate, updateRelease } from "@/server/services/platform";

export const PATCH = ownerRoute({ body: releaseUpdate, limit: 60 }, async ({ params, body, adminId, ip }) => updateRelease(zUuid.parse(params.id), body, { adminId, ip }));
