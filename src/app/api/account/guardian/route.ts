import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { consentPolicyFor, latestConsent, openConsentRequest, sendGuardianEmail } from "@/server/consent";
import { guardianRequestSchema } from "@/lib/validation";
import { badRequest } from "@/server/errors";

export const GET = handler({ auth: "user" }, async ({ user, db }) => {
  const consent = await db((tx) => latestConsent(tx, user.id));
  return { needsGuardian: user.needsGuardian, consent };
});

export const POST = handler({ auth: "user", body: guardianRequestSchema, limit: "emailResend" }, async ({ user, body }) => {
  if (!user.needsGuardian) throw badRequest("Your account doesn't need a parent's consent.");
  if (body.guardianEmail.toLowerCase() === user.email.toLowerCase()) {
    throw badRequest("Use your parent's or guardian's own e-mail.", { guardianEmail: "Use your parent's or guardian's own e-mail" });
  }
  const sent = await asSystem(async (tx) => {
    const [u] = await tx<{ residence_country: string | null; nickname: string }[]>`
      select u.residence_country, p.nickname from public.users u join public.profiles p on p.user_id = u.id where u.id = ${user.id}`;
    const policy = await consentPolicyFor(tx, u?.residence_country);
    const token = await openConsentRequest(tx, user.id, body.guardianEmail, policy);
    return { token, nickname: u?.nickname ?? "", consentAge: policy.consentAge };
  }, user.id);
  await sendGuardianEmail(body.guardianEmail, sent.nickname, user.age, sent.consentAge, sent.token);
  return { ok: true };
});
