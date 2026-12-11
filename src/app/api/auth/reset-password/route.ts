import { handler } from "@/server/api";
import { resetPasswordSchema } from "@/lib/validation";
import { resetPassword } from "@/server/accounts";

export const POST = handler({ auth: "none", body: resetPasswordSchema, limit: "passwordReset" }, async ({ body }) => {
  await resetPassword(body.token, body.password);
  return { ok: true };
});
