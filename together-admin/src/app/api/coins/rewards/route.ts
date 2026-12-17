import { ownerRoute } from "@/server/http";
import { rewardRulesInput, saveRewardRules } from "@/server/services/coins";

export const PUT = ownerRoute({ body: rewardRulesInput, limit: 20 }, async ({ body, adminId, ip }) => saveRewardRules(body, { adminId, ip }));
