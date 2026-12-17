import { json, publicRoute } from "@/server/http";
import { clearSessionCookie, cookieName, loadSession, revokeSession } from "@/server/auth/session";
import { authEvent, audit } from "@/server/audit";
import { tx, sql } from "@/server/db";

/** Signs out: the session is closed on the server and the cookie removed. */
export const POST = publicRoute({}, async ({ req, ip, ua }) => {
  const session = await loadSession(req.cookies.get(cookieName())?.value, { touch: false, userAgent: ua, ip });
  if (session) {
    const [owner] = await sql()<{ admin_id: string }[]>`select admin_id from owner_admin.owner where id = 1`;
    await tx(async (t) => {
      await revokeSession(t, session.id, "logout");
      await authEvent(t, "logout", { ip, userAgent: ua, sessionId: session.id });
      if (owner && session.stage === "active") await audit(t, { adminId: owner.admin_id, action: "auth.logout", ip });
    });
  }
  const res = json({ ok: true });
  clearSessionCookie(res);
  return res;
});
