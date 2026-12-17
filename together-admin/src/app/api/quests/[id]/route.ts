import { z } from "zod";
import { ownerRoute, zReason, zUuid } from "@/server/http";
import { deleteQuest, questInput, questStatusInput, saveQuest, setQuestStatus } from "@/server/services/quests";

export const PUT = ownerRoute({ body: questInput, limit: 30 }, async ({ params, body, adminId, ip }) => saveQuest(zUuid.parse(params.id), body, { adminId, ip }));
export const PATCH = ownerRoute({ body: questStatusInput, limit: 30 }, async ({ params, body, adminId, ip }) => setQuestStatus(zUuid.parse(params.id), body, { adminId, ip }));
export const DELETE = ownerRoute({ body: z.object({ reason: zReason }).strict(), limit: 20 }, async ({ params, body, adminId, ip }) => deleteQuest(zUuid.parse(params.id), body.reason, { adminId, ip }));
