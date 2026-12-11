import { z } from "zod";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { consumeToken } from "@/server/accounts";
import { badRequest } from "@/server/errors";

export const POST = handler({ auth: "none", body: z.object({ token: z.string().min(20).max(200) }), limit: "emailResend" }, async ({ body }) => {
  await asSystem(async (tx) => {
    const userId = await consumeToken(tx, body.token, "email_verify");
    if (!userId) throw badRequest("This confirmation link is invalid or has expired.");
    await tx`update public.users set email_verified_at = coalesce(email_verified_at, now()) where id = ${userId}`;
  });
  return { ok: true };
});
