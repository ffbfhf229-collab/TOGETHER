import "server-only";
import { asSystem, type Tx } from "./db";
import { issueToken } from "./accounts";
import { sendMail } from "./mail";
import { env } from "./env";
import { sha256 } from "./crypto";
import { badRequest, forbidden, unauthorized } from "./errors";
import { firebaseEnabled } from './firebase';
import type { SessionUser } from './auth';
import { notify, audit } from "./notify";
import { publish } from "./realtime";
import { ageOn } from "@/lib/validation";

/**
 * Age and parental-consent policy.
 *
 * The thresholds live in public.consent_policies (one row per country plus a
 * '*' default) so they can follow legal review per jurisdiction without a
 * code change. The age is always calculated here, on the server, from the
 * date of birth; nothing the browser says about age is trusted.
 */
export type ConsentPolicy = { jurisdiction: string; minimumAge: number; consentAge: number; policyVersion: string; legalNote: string };

export async function consentPolicyFor(tx: Tx, country: string | null | undefined): Promise<ConsentPolicy> {
  const [p] = await tx<{ jurisdiction: string; minimum_age: number; consent_age: number; policy_version: string; legal_note: string }[]>`
    select jurisdiction, minimum_age, consent_age, policy_version, legal_note from public.consent_policies
     where jurisdiction = ${country ?? "*"} or jurisdiction = '*'
     order by (jurisdiction = '*') limit 1`;
  // A missing default would be a broken install: fail closed (strictest common EU age).
  if (!p) return { jurisdiction: "*", minimumAge: 13, consentAge: 16, policyVersion: "fallback", legalNote: "" };
  return { jurisdiction: p.jurisdiction, minimumAge: p.minimum_age, consentAge: p.consent_age, policyVersion: p.policy_version, legalNote: p.legal_note };
}

/** What a date of birth means under the policy of the given country. */
export function assessAge(birthDate: string, policy: ConsentPolicy) {
  const age = ageOn(birthDate);
  return { age, tooYoung: age < policy.minimumAge, needsGuardian: age < policy.consentAge, isMinor: age < 18 };
}

/**
 * Opens a consent request: earlier open requests are superseded, the request
 * is recorded with the policy that applied, and a one-time link is issued.
 */
export async function openConsentRequest(tx: Tx, userId: string, guardianEmail: string, policy: ConsentPolicy) {
  await tx`update public.parental_consents set status = 'superseded', decided_at = now() where user_id = ${userId} and status = 'pending'`;
  await tx`
    insert into public.parental_consents (user_id, guardian_email, status, jurisdiction, consent_age, policy_version)
    values (${userId}, ${guardianEmail}, 'pending', ${policy.jurisdiction}, ${policy.consentAge}, ${policy.policyVersion})`;
  await tx`update public.users set guardian_email = ${guardianEmail} where id = ${userId}`;
  return issueToken(tx, userId, "guardian_consent");
}

export async function sendGuardianEmail(guardianEmail: string, nickname: string, age: number, consentAge: number, token: string) {
  await sendMail({
    to: guardianEmail,
    subject: "Your child wants to join TOGETHER: your consent is needed",
    heading: "Parental consent request",
    lines: [
      `Someone aged ${age} created the account "${nickname}" on TOGETHER and gave your e-mail address as their parent or guardian.`,
      "TOGETHER is a social platform to find friends, teammates, verified clubs and events. Members under 18 are only matched with and messaged by other members under 18, adults cannot contact them, and their exact age, city and location are hidden by default.",
      `Our policy requires a parent or guardian to agree for members under ${consentAge}. Until you decide, the account stays locked: it can browse, but cannot post, chat, add friends or appear in friend search.`,
      `What we process: the nickname, e-mail, date of birth, profile details your child adds, and their posts and messages. Read the Privacy Policy: ${env.appUrl}/legal/privacy`,
      "The link below opens a page where you can agree or decline. If you don't know about this account, decline or simply ignore this e-mail; it will stay locked. The link works for 14 days.",
    ],
    action: { label: "Review and decide", url: `${env.appUrl}/guardian-consent?token=${token}` },
  });
}

/** Details the consent page shows before the parent decides (does not use up the link). */
function requireGuardianIdentity(user: SessionUser | null | undefined, childId: string, email: string) {
  if (!firebaseEnabled()) return;
  if (!user) throw unauthorized('Sign in with the parent or guardian account to review this request.');
  if (!user.emailVerified || user.age < 18 || user.id === childId || user.email.toLowerCase() !== email.toLowerCase()) {
    throw forbidden('Only the named parent or guardian can decide. Sign in with their verified adult account.');
  }
}
export async function peekConsent(token: string, guardian?: SessionUser | null) {
  return asSystem(async (tx) => {
    const [row] = await tx<{ user_id: string; nickname: string; birth_date: string; consent_age: number; policy_version: string; guardian_email: string }[]>`
      select t.user_id, p.nickname, to_char(u.birth_date, 'YYYY-MM-DD') as birth_date, pc.consent_age, pc.policy_version, pc.guardian_email
        from public.auth_tokens t
        join public.users u on u.id = t.user_id and u.deleted_at is null
        join public.profiles p on p.user_id = t.user_id
        join lateral (select * from public.parental_consents c where c.user_id = t.user_id and c.status = 'pending' order by c.requested_at desc limit 1) pc on true
       where t.token_hash = ${sha256(token)} and t.kind = 'guardian_consent' and t.used_at is null and t.expires_at > now()`;
    if (!row) return null;
    requireGuardianIdentity(guardian, row.user_id, row.guardian_email);
    return { nickname: row.nickname, age: ageOn(row.birth_date), consentAge: row.consent_age, policyVersion: row.policy_version };
  });
}

/** Records the parent's decision. The link works once. */
export async function decideConsent(token: string, decision: "grant" | "decline", meta: { ipHash: string; userAgent: string | null; guardian?: SessionUser | null }) {
  const result = await asSystem(async (tx) => {
    const [t] = await tx<{ user_id: string }[]>`
      update public.auth_tokens set used_at = now()
       where token_hash = ${sha256(token)} and kind = 'guardian_consent' and used_at is null and expires_at > now()
       returning user_id`;
    if (!t) throw badRequest("This consent link is invalid, was already used or has expired. Your child can send a new one from their account.");
    const [pending] = await tx<{ guardian_email: string }[]>`select guardian_email from public.parental_consents where user_id = ${t.user_id} and status = 'pending' order by requested_at desc limit 1 for update`;
    if (!pending) throw badRequest('There is no open consent request for this account.');
    requireGuardianIdentity(meta.guardian, t.user_id, pending.guardian_email);
    const [c] = await tx<{ id: string }[]>`
      update public.parental_consents
         set status = ${decision === "grant" ? "granted" : "declined"}, decided_at = now(),
             decision_ip_hash = ${meta.ipHash}, decision_user_agent = ${meta.userAgent?.slice(0, 200) ?? null}
       where id = (select id from public.parental_consents where user_id = ${t.user_id} and status = 'pending' order by requested_at desc limit 1)
       returning id`;
    if (!c) throw badRequest("There is no open consent request for this account.");
    if (decision === "grant") await tx`update public.users set guardian_consent_at = now() where id = ${t.user_id}`;
    await audit(tx, null, decision === "grant" ? "guardian.consent.granted" : "guardian.consent.declined", { type: "user", id: t.user_id }, { consentId: c.id });
    await notify(tx, { userId: t.user_id, type: "guardian_consent", actorId: null, entityType: "user", entityId: t.user_id, data: { status: decision === "grant" ? "granted" : "declined" } });
    await publish(tx, { to: [t.user_id], type: "account", data: { event: "guardian_consent" } });
    const [p] = await tx<{ nickname: string }[]>`select nickname from public.profiles where user_id = ${t.user_id}`;
    return { nickname: p?.nickname ?? "" };
  });
  return result;
}

/** The member's latest consent request, for the account banner. */
export async function latestConsent(tx: Tx, userId: string) {
  const [c] = await tx<{ status: string; guardian_email: string; requested_at: Date }[]>`
    select status, guardian_email, requested_at from public.parental_consents
     where user_id = ${userId} and status in ('pending', 'declined', 'granted')
     order by requested_at desc limit 1`;
  if (!c) return null;
  const [name, domain] = c.guardian_email.split("@");
  return {
    status: c.status as "pending" | "declined" | "granted",
    guardianEmail: `${name.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, name.length - 2)))}@${domain}`,
    requestedAt: c.requested_at.toISOString(),
  };
}
