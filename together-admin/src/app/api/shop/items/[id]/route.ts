import { z } from "zod";
import { ownerRoute, zReason, zUuid } from "@/server/http";
import { deleteItem, itemInput, setItemStatus, statusInput, updateItem } from "@/server/services/shop";

export const PUT = ownerRoute({ body: z.object({ item: itemInput, reason: zReason }).strict(), limit: 30 }, async ({ params, body, adminId, ip }) => updateItem(zUuid.parse(params.id), body.item, body.reason, { adminId, ip }));
export const PATCH = ownerRoute({ body: statusInput, limit: 30 }, async ({ params, body, adminId, ip }) => setItemStatus(zUuid.parse(params.id), body, { adminId, ip }));
export const DELETE = ownerRoute({ body: z.object({ reason: zReason }).strict(), limit: 20 }, async ({ params, body, adminId, ip }) => deleteItem(zUuid.parse(params.id), body.reason, { adminId, ip }));
