import { z } from "zod";
import { handler } from "@/server/api";
import { startCheckout } from "@/server/billing";

const schema = z.object({
  // TOGETHER PREMIUM (for you) or TOGETHER CLUB (for a club you own). Legacy Plus/Master are no longer sold.
  plan: z.enum(["premium", "club"]),
  clubId: z.uuid().optional(),
  interval: z.enum(["month", "year"]).optional().default("month"),
});

export const POST = handler({ auth: "member", body: schema, limit: "checkout" }, async ({ user, body }) => {
  return startCheckout(user, body.plan, body.clubId, body.interval);
});
