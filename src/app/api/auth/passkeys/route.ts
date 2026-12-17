import { z } from "zod";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { handler } from "@/server/api";
import { listPasskeys, passkeysAvailable, registerPasskey, registrationOptions } from "@/server/passkeys";

const credential = z.object({ id: z.string().min(16).max(1400), rawId: z.string().max(1400), type: z.literal("public-key") }).passthrough();
const body = z.discriminatedUnion("step", [
  z.object({ step: z.literal("options") }),
  z.object({ step: z.literal("verify"), challengeId: z.string().max(40), response: credential, name: z.string().trim().max(60).optional() }),
]);

/** The member's passkeys (names and dates only). */
export const GET = handler({ auth: "user" }, async ({ user }) => ({ available: passkeysAvailable(), items: await listPasskeys(user.id) }));

/** Add a passkey: "options" asks the device to create one, "verify" checks and saves its public key. */
export const POST = handler({ auth: "user", body, limit: "settings" }, async ({ user, body }) => {
  if (body.step === "options") return registrationOptions(user);
  return { passkey: await registerPasskey(user, body.challengeId, body.response as unknown as RegistrationResponseJSON, body.name, null) };
});
