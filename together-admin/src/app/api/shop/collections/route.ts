import { ownerRoute } from "@/server/http";
import { collectionInput, listCollections, saveCollection } from "@/server/services/shop";

export const GET = ownerRoute({}, async () => ({ items: await listCollections() }));
export const POST = ownerRoute({ body: collectionInput, limit: 20 }, async ({ body, adminId, ip }) => saveCollection(null, body, { adminId, ip }));
