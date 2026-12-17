import { z } from "zod";
import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { consumeToken } from "@/server/accounts";
import { badRequest } from "@/server/errors";
import { firebaseEnabled, withFirebase } from '@/server/firebase';
import { firebaseApplyVerification, firebaseAuth } from '@/server/firebase-provider.mjs';

export const POST = handler({ auth: "none", body: z.object({ token: z.string().min(20, "This link is incomplete. Open it again from the e-mail or ask for a new one.").max(200) }), limit: "emailResend" }, async ({ body }) => {
  if (firebaseEnabled()) {
    const result = await withFirebase(() => firebaseApplyVerification(body.token));
    const identity = await withFirebase(() => firebaseAuth().getUser(result.localId));
    if (!identity.emailVerified) throw badRequest('The email is not verified yet.');
    await asSystem(tx => tx`update public.users set email_verified_at = now() where firebase_uid = ${identity.uid}`);
    return { ok: true };
  }
  await asSystem(async (tx) => {
    const userId = await consumeToken(tx, body.token, "email_verify");
    if (!userId) throw badRequest("This confirmation link is invalid or has expired.");
    await tx`update public.users set email_verified_at = coalesce(email_verified_at, now()) where id = ${userId}`;
  });
  return { ok: true };
});
