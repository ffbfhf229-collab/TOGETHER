import { z } from "zod";
import { ownerRoute, zReason } from "@/server/http";
import { createItem, itemInput, itemQuery, listItems } from "@/server/services/shop";

export const GET = ownerRoute({ query: itemQuery }, async ({ query }) => listItems(query));
export const POST = ownerRoute({ body: z.object({ item: itemInput, reason: zReason }).strict(), limit: 30 }, async ({ body, adminId, ip }) => createItem(body.item, body.reason, { adminId, ip }));
