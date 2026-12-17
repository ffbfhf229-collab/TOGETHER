import { ownerRoute, zUuid } from "@/server/http";
import { collectionInput, saveCollection } from "@/server/services/shop";

export const PUT = ownerRoute({ body: collectionInput, limit: 20 }, async ({ params, body, adminId, ip }) => saveCollection(zUuid.parse(params.id), body, { adminId, ip }));
