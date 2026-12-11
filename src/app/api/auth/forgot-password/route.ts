import { z } from "zod";
import { handler } from "@/server/api";
import { emailSchema } from "@/lib/validation";
import { requestPasswordReset } from "@/server/accounts";

export const POST = handler({ auth: "none", body: z.object({ email: emailSchema }), limit: "passwordReset" }, async ({ body }) => {
  await requestPasswordReset(body.email);
  return { ok: true };
});
