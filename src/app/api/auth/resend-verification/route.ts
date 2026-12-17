import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { issueEmailVerification, sendVerificationEmail } from "@/server/accounts";
import { mailConfigured } from "@/server/mail";
import { firebaseEnabled, withFirebase } from '@/server/firebase';
import { firebaseAuth, firebaseSendVerification } from '@/server/firebase-provider.mjs';

/** Sends a new link and code. The previous ones stop working. */
export const POST = handler({ auth: "user", limit: "emailResend" }, async ({ user }) => {
  if (user.emailVerified) return { ok: true, alreadyVerified: true };
  if (firebaseEnabled()) {
    const [account] = await asSystem(tx => tx<{ firebase_uid: string }[]>`select firebase_uid from public.users where id = ${user.id}`);
    const identity = await withFirebase(() => firebaseAuth().getUser(account.firebase_uid));
    if (identity.emailVerified) {
      await asSystem(tx => tx`update public.users set email_verified_at = now() where id = ${user.id}`);
      return { ok: true, alreadyVerified: true };
    }
    await withFirebase(() => firebaseSendVerification(account.firebase_uid));
    return { ok: true, delivered: true, configured: true };
  }
  const { token, code } = await asSystem((tx) => issueEmailVerification(tx, user.id));
  const result = await sendVerificationEmail(user.email, user.displayName || user.nickname, token, code);
  return { ok: true, delivered: result.delivered, configured: mailConfigured() };
});
