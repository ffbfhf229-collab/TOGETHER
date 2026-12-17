import { ownerRoute } from "@/server/http";
import { notificationCenter } from "@/server/services/inbox";
export const GET = ownerRoute({}, async () => notificationCenter());
