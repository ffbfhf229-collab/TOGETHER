import { z } from "zod";
import { json, publicRoute } from "@/server/http";
import { passwordStep } from "@/server/auth/login";
import { cookieName, loadSession, revokeSession, setSessionCookie } from "@/server/auth/session";
import { tx } from "@/server/db";

/** Step 1 of signing in: the owner password. Never says what the right password is. */
export const POST = publicRoute({ body: z.object({ password: z.string().min(1, "Enter the password.").max(256) }) }, async ({ req, body, ip, ua }) => {
  // A new sign-in always starts a new session: an earlier one from this browser is closed.
  const previous = await loadSession(req.cookies.get(cookieName())?.value, { touch: false, userAgent: ua, ip });
  if (previous) await tx((t) => revokeSession(t, previous.id, "replaced_by_login"));
  const r = await passwordStep(body.password, { ip, ua });
  const res = json({ next: r.next, expiresAt: r.session.expiresAt });
  setSessionCookie(res, r.token);
  return res;
});
