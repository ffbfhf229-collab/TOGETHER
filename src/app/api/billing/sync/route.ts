import { z } from "zod";
import { handler } from "@/server/api";
import { syncAfterCheckout } from "@/server/billing";

const schema = z.object({ sessionId: z.string().regex(/^cs_[A-Za-z0-9_]+$/).max(255).optional() });

export const POST = handler({ auth: "user", body: schema, limit: "checkout" }, async ({ user, body }) => {
  return syncAfterCheckout(user, body.sessionId ?? null);
});
