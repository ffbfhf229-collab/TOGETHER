import { ownerRoute } from "@/server/http";
import { deployBody, deployOverview, requestDeploy } from "@/server/services/deploy";

export const GET = ownerRoute({}, async () => deployOverview());

/** Asks Render to build and deploy a commit from the repository. Needs the typed confirmation and the password. */
export const POST = ownerRoute({ body: deployBody, limit: 10 }, async ({ body, adminId, ip, ua }) => requestDeploy(body, { adminId, ip, ua }));
