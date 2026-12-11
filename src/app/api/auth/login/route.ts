import { handler } from "@/server/api";
import { loginSchema } from "@/lib/validation";
import { login } from "@/server/accounts";
import { setSessionCookie } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { sha256 } from "@/server/crypto";

export const POST = handler({ auth: "none", body: loginSchema, limit: "login" }, async ({ body, req }) => {
  await rateLimit("loginEmail", sha256(body.email.toLowerCase()).slice(0, 24));
  const { session } = await login(body.email, body.password, req.headers.get("user-agent"));
  await setSessionCookie(session);
  return { ok: true };
});
