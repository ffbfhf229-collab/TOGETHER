import { ownerRoute } from "@/server/http";
import { collectionQuery, collectionAction, listCollections, manageCollection } from "@/server/services/collections";
export const GET = ownerRoute({ query: collectionQuery }, async ({ query }) => listCollections(query));
export const PATCH = ownerRoute({ body: collectionAction, limit: 30 }, async ({ body, adminId, ip }) => manageCollection(body, { adminId, ip }));
