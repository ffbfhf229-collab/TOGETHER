import { ownerRoute } from "@/server/http";
import { listQuests, questInput, questQuery, saveQuest } from "@/server/services/quests";

export const GET = ownerRoute({ query: questQuery }, async ({ query }) => listQuests(query));
export const POST = ownerRoute({ body: questInput, limit: 30 }, async ({ body, adminId, ip }) => saveQuest(null, body, { adminId, ip }));
