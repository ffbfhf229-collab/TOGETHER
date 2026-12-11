import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { issueEmailVerification, sendVerificationEmail } from "@/server/accounts";
import { mailConfigured } from "@/server/mail";

/** Sends a new link and code. The previous ones stop working. */
export const POST = handler({ auth: "user", limit: "emailResend" }, async ({ user }) => {
  if (user.emailVerified) return { ok: true, alreadyVerified: true };
  const { token, code } = await asSystem((tx) => issueEmailVerification(tx, user.id));
  const result = await sendVerificationEmail(user.email, user.displayName || user.nickname, token, code);
  return { ok: true, delivered: result.delivered, configured: mailConfigured() };
});
