import { z } from "zod";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { ApiError } from "@/server/errors";
import { verifyPassword } from "@/server/crypto";
import { markReauthenticated, reauthOptions, reauthWithPasskey, REAUTH_WINDOW_MIN } from "@/server/passkeys";

const credential = z.object({ id: z.string().min(16).max(1400), rawId: z.string().max(1400), type: z.literal("public-key") }).passthrough();
const body = z.discriminatedUnion("step", [
  z.object({ step: z.literal("password"), password: z.string().min(1).max(200) }),
  z.object({ step: z.literal("options") }),
  z.object({ step: z.literal("verify"), challengeId: z.string().max(40), response: credential }),
]);

/** Step-up: confirm it's you (password or passkey) before sensitive changes. Valid for 10 minutes on this device. */
export const POST = handler({ auth: "user", body, limit: "login" }, async ({ user, body }) => {
  if (body.step === "options") return reauthOptions(user);
  if (body.step === "verify") {
    await reauthWithPasskey(user, body.challengeId, body.response as unknown as AuthenticationResponseJSON);
  } else {
    const [u] = await asSystem((tx) => tx<{ password_hash: string | null }[]>`select password_hash from public.users where id = ${user.id}`);
    if (!(await verifyPassword(body.password, u?.password_hash ?? null))) throw new ApiError(401, "invalid_credentials", "That password isn't right.");
    await markReauthenticated(user);
  }
  return { ok: true, validForMinutes: REAUTH_WINDOW_MIN };
});
