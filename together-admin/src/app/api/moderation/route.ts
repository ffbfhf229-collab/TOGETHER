import { ownerRoute } from "@/server/http";
import { moderationOverview, moderationQuery } from "@/server/services/moderation";

export const GET = ownerRoute({ query: moderationQuery }, async ({ query }) => moderationOverview(query));
