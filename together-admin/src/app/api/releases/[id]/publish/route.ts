import { ownerRoute, zUuid } from "@/server/http";
import { publishRelease, releasePublish } from "@/server/services/platform";

export const POST = ownerRoute({ body: releasePublish, limit: 30 }, async ({ params, body, adminId, ip }) => publishRelease(zUuid.parse(params.id), body, { adminId, ip }));
