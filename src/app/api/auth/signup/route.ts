import { handler } from "@/server/api";
import { signupSchema } from "@/lib/validation";
import { signup } from "@/server/accounts";
import { setSessionCookie } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";

export const POST = handler({ auth: "none", body: signupSchema, limit: "signup" }, async ({ body, req }) => {
  // Per-IP limit above; this ceiling also holds if a client rotates its IP.
  await rateLimit("signupGlobal", "all");
  const { userId, session, mailDelivered } = await signup(body, req.headers.get("user-agent"));
  await setSessionCookie(session);
  return { ok: true, userId, mailDelivered };
});
