import { ownerRoute } from "@/server/http";
import { adsQuery, campaignInput, listAds, saveCampaign } from "@/server/services/ads";

export const GET = ownerRoute({ query: adsQuery }, async ({ query }) => listAds(query));
export const POST = ownerRoute({ body: campaignInput, limit: 30 }, async ({ body, adminId, ip }) => saveCampaign(null, body, { adminId, ip }));
