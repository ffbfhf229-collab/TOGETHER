import { z } from "zod";
import { handler } from "@/server/api";
import { notFound } from "@/server/errors";
import { removePasskey, renamePasskey } from "@/server/passkeys";

const id = z.uuid();

export const PATCH = handler({ auth: "user", body: z.object({ name: z.string().trim().min(1, "Give it a name").max(60) }), limit: "settings" }, async ({ user, body, params }) => {
  if (!id.safeParse(params.id).success) throw notFound();
  await renamePasskey(user.id, params.id, body.name);
  return { ok: true };
});

/** Needs a fresh confirmation (POST /api/auth/reauth) from the last 10 minutes. */
export const DELETE = handler({ auth: "user", limit: "settings" }, async ({ user, params }) => {
  if (!id.safeParse(params.id).success) throw notFound();
  await removePasskey(user, params.id, null);
  return { ok: true };
});
