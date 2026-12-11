import { handler } from "@/server/api";
import { changePasswordSchema } from "@/lib/validation";
import { changePassword } from "@/server/accounts";

export const POST = handler({ auth: "user", body: changePasswordSchema, limit: "passwordReset" }, async ({ body, user }) => {
  await changePassword(user.id, body.currentPassword, body.newPassword, user.sessionId);
  return { ok: true };
});
