import { ownerRoute } from "@/server/http";
import { createRelease, listReleases, releaseBody } from "@/server/services/platform";

export const GET = ownerRoute({}, async () => ({ items: await listReleases() }));
export const POST = ownerRoute({ body: releaseBody, limit: 30 }, async ({ body, adminId, ip }) => createRelease(body, { adminId, ip }));
