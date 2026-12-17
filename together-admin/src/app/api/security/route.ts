import { ownerRoute } from "@/server/http";
import { securityList, securityQuery, securitySummary } from "@/server/services/security";

export const GET = ownerRoute({ query: securityQuery }, async ({ query, session }) => {
  const [summary, list] = await Promise.all([securitySummary(), securityList(query, session.id)]);
  return { summary, list };
});
