import { z } from "zod";
import { handler } from "@/server/api";
import { startCheckout } from "@/server/billing";

const schema = z.object({
  plan: z.enum(["plus", "master", "club"]),
  clubId: z.uuid().optional(),
  interval: z.enum(["month", "year"]).optional().default("month"),
});

export const POST = handler({ auth: "member", body: schema, limit: "checkout" }, async ({ user, body }) => {
  return startCheckout(user, body.plan, body.clubId, body.interval);
});
