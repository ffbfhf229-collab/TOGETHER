import { z } from "zod";
import { AdminError, json, publicRoute } from "@/server/http";
import { mfaStep } from "@/server/auth/login";
import { cookieName, loadSession, setSessionCookie } from "@/server/auth/session";

/** Step 2 of signing in: the 6-digit code from the authenticator app. */
export const POST = publicRoute({ body: z.object({ code: z.string().trim().regex(/^\d{3}\s?\d{3}$/, "Enter the 6-digit code.") }) }, async ({ req, body, ip, ua }) => {
  const session = await loadSession(req.cookies.get(cookieName())?.value, { touch: false, userAgent: ua, ip });
  if (!session || session.stage !== "mfa") throw new AdminError(401, "mfa_expired", "The sign-in took too long. Enter the password again.");
  const r = await mfaStep(session, body.code, { ip, ua });
  const res = json({ next: "done", expiresAt: r.session.expiresAt });
  setSessionCookie(res, r.token);
  return res;
});
