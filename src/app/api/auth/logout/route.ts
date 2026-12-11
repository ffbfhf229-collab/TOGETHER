import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { clearSessionCookie } from "@/server/auth";

export const POST = handler({ auth: "none" }, async ({ user }) => {
  if (user) await asSystem((tx) => tx`delete from public.sessions where id = ${user.sessionId}`);
  await clearSessionCookie();
  return { ok: true };
});
