import { z } from "zod";
import { handler } from "@/server/api";
import { verifyEmailCode } from "@/server/accounts";

const schema = z.object({
  code: z.string().transform((s) => s.replace(/\s+/g, "")).pipe(z.string().regex(/^\d{6}$/, "Enter the 6 digits from the e-mail")),
});

/**
 * Verifies the signed-in member's own e-mail with the 6-digit code. Limited per
 * member (10 per 15 minutes) and per request (5 wrong codes close it).
 */
export const POST = handler({ auth: "user", body: schema, limit: "verifyCode" }, async ({ user, body }) => {
  if (user.emailVerified) return { ok: true, alreadyVerified: true };
  await verifyEmailCode(user.id, body.code);
  return { ok: true };
});
