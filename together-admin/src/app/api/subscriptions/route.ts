import { z } from "zod";
import { ownerRoute } from "@/server/http";
import { subscriptions } from "@/server/services/stripe";

export const GET = ownerRoute({ query: z.object({ refresh: z.enum(["0", "1"]).optional() }) }, async ({ query }) => subscriptions(query.refresh === "1"));
