import { ownerRoute } from "@/server/http";
import { fullHealth } from "@/server/services/health";

export const GET = ownerRoute({}, async () => fullHealth());
