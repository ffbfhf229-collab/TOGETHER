import { z } from "zod";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { handler } from "@/server/api";
import { setSessionCookie } from "@/server/auth";
import { loginOptions, loginWithPasskey } from "@/server/passkeys";

const credential = z.object({ id: z.string().min(16).max(1400), rawId: z.string().max(1400), type: z.literal("public-key") }).passthrough();
const body = z.discriminatedUnion("step", [
  z.object({ step: z.literal("options") }),
  z.object({ step: z.literal("verify"), challengeId: z.string().max(40), response: credential }),
]);

/** Sign in with a passkey. Shares the login rate limit with the password form. */
export const POST = handler({ auth: "none", body, limit: "login" }, async ({ body, req }) => {
  if (body.step === "options") return loginOptions();
  const { session } = await loginWithPasskey(body.challengeId, body.response as unknown as AuthenticationResponseJSON, req.headers.get("user-agent"), null);
  await setSessionCookie(session);
  return { ok: true };
});
