import { z } from "zod";
import { ownerRoute, zReason, zUuid } from "@/server/http";
import { campaignInput, campaignStatusInput, deleteCampaign, saveCampaign, setCampaignStatus } from "@/server/services/ads";

export const PUT = ownerRoute({ body: campaignInput, limit: 30 }, async ({ params, body, adminId, ip }) => saveCampaign(zUuid.parse(params.id), body, { adminId, ip }));
export const PATCH = ownerRoute({ body: campaignStatusInput, limit: 30 }, async ({ params, body, adminId, ip }) => setCampaignStatus(zUuid.parse(params.id), body, { adminId, ip }));
export const DELETE = ownerRoute({ body: z.object({ reason: zReason }).strict(), limit: 20 }, async ({ params, body, adminId, ip }) => deleteCampaign(zUuid.parse(params.id), body.reason, { adminId, ip }));
