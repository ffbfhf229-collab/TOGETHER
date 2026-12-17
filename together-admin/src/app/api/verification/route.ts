import { ownerRoute } from "@/server/http";
import { verificationOverview, verificationQuery } from "@/server/services/verification";

export const GET = ownerRoute({ query: verificationQuery }, async ({ query }) => verificationOverview(query));
