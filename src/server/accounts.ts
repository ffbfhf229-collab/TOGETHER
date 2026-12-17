import "server-only";
import { asSystem, type Tx } from "./db";
import crypto from "node:crypto";
import { hashPassword, verifyPassword, passwordNeedsUpgrade, randomToken, sha256, hmac } from "./crypto";
import { createSession } from "./auth";
import { sendMail, MailError } from "./mail";
import { env } from "./env";
import { badRequest, conflict, ApiError } from "./errors";
import { checkText } from "./moderation";
import type { SignupInput } from "@/lib/validation";
import { POLICY_VERSION } from "@/lib/constants";
import { consentPolicyFor, assessAge, openConsentRequest, sendGuardianEmail } from "./consent";
import { firebaseEnabled, sealFirebaseSession, withFirebase } from './firebase';
import { firebaseAuth, firebaseSignup, firebaseLogin, firebaseCookie, firebaseSendVerification, firebaseSendReset, firebaseResetPassword } from './firebase-provider.mjs';
import { assertRegistrationsOpen } from "./platform";

type TokenKind = "email_verify" | "password_reset" | "guardian_consent";
const TOKEN_TTL: Record<TokenKind, string> = { email_verify: "24 hours", password_reset: "1 hour", guardian_consent: "14 days" };
/** Wrong codes allowed per verification request before it is closed. */
export const MAX_CODE_ATTEMPTS = 5;
const codeHash = (userId: string, code: string) => hmac(`email_verify:${userId}:${code}`);

export async function issueToken(tx: Tx, userId: string, kind: TokenKind): Promise<string> {
  const token = randomToken(32);
  await tx`update public.auth_tokens set used_at = now() where user_id = ${userId} and kind = ${kind} and used_at is null`;
  await tx`
    insert into public.auth_tokens (user_id, kind, token_hash, expires_at)
    values (${userId}, ${kind}, ${sha256(token)}, now() + ${TOKEN_TTL[kind]}::interval)`;
  return token;
}

/** A new e-mail verification request: a link token and a 6-digit code. Earlier open requests are closed. */
export async function issueEmailVerification(tx: Tx, userId: string): Promise<{ token: string; code: string }> {
  const token = await issueToken(tx, userId, "email_verify");
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  await tx`update public.auth_tokens set code_hash = ${codeHash(userId, code)} where token_hash = ${sha256(token)}`;
  return { token, code };
}

/**
 * Checks a typed code for the signed-in member's own open request. Wrong codes
 * count against the request; the 5th wrong code closes it. Marks the e-mail as
 * verified only when the code matched and the request was still open.
 */
export async function verifyEmailCode(userId: string, code: string): Promise<void> {
  if (firebaseEnabled()) throw badRequest('Use the verification link in your email, then check verification status in the app.');
  // The outcome is decided inside the transaction but errors are thrown after it,
  // so a wrong attempt is committed (throwing inside would roll the counter back).
  const outcome = await asSystem(async (tx): Promise<{ ok: true } | { ok: false; left: number } | { ok: false; expired: true }> => {
    const [req] = await tx<{ id: string; code_hash: string | null; attempts: number }[]>`
      select id, code_hash, attempts from public.auth_tokens
       where user_id = ${userId} and kind = 'email_verify' and used_at is null and expires_at > now()
       order by created_at desc limit 1 for update`;
    if (!req?.code_hash) return { ok: false, expired: true };
    const expected = Buffer.from(req.code_hash, "hex");
    const given = Buffer.from(codeHash(userId, code), "hex");
    if (expected.length === given.length && crypto.timingSafeEqual(expected, given)) {
      await tx`update public.auth_tokens set used_at = now() where id = ${req.id}`;
      await tx`update public.users set email_verified_at = coalesce(email_verified_at, now()) where id = ${userId}`;
      return { ok: true };
    }
    const attempts = req.attempts + 1;
    await tx`update public.auth_tokens set attempts = ${attempts}, used_at = case when ${attempts} >= ${MAX_CODE_ATTEMPTS} then now() else null end where id = ${req.id}`;
    return { ok: false, left: MAX_CODE_ATTEMPTS - attempts };
  });
  if (outcome.ok) return;
  if ("expired" in outcome) throw badRequest("This code has expired or was already used. Send yourself a new one.", { code: "Expired" });
  throw outcome.left > 0
    ? badRequest(`That code isn't right. ${outcome.left} ${outcome.left === 1 ? "try" : "tries"} left.`, { code: "Wrong code" })
    : badRequest("Too many wrong codes. For your safety this code no longer works: send yourself a new one.", { code: "Locked" });
}

export async function consumeToken(tx: Tx, token: string, kind: TokenKind): Promise<string | null> {
  const [row] = await tx<{ user_id: string }[]>`
    update public.auth_tokens set used_at = now()
     where token_hash = ${sha256(token)} and kind = ${kind} and used_at is null and expires_at > now()
     returning user_id`;
  return row?.user_id ?? null;
}

export async function sendVerificationEmail(email: string, name: string, token: string, code: string) {
  return sendMail({
    to: email,
    subject: "Welcome to TOGETHER — Verify your email",
    heading: `Welcome to TOGETHER, ${name}`,
    lines: [
      "You're one step away from finding your people: friends, teammates, clubs and communities near you.",
      "Please confirm that this is your e-mail address. It keeps your account safe and lets you get back in if you ever forget your password.",
    ],
    action: { label: "VERIFY MY EMAIL", url: `${env.appUrl}/verify-email?token=${token}` },
    code: { label: "Or enter this code in the app", value: code },
    note: "The button and the code work once and expire in 24 hours. If you didn't create a TOGETHER account, you can ignore this e-mail: nothing happens without the confirmation.",
  });
}

/** Security notice after the password changed (by the member or through a reset link). */
async function sendPasswordChangedEmail(userId: string, how: "changed" | "reset") {
  const [u] = await asSystem((tx) => tx<{ email: string; nickname: string }[]>`
    select u.email, p.nickname from public.users u join public.profiles p on p.user_id = u.id where u.id = ${userId}`);
  if (!u) return;
  await sendMail({
    to: u.email,
    subject: "Your TOGETHER password was changed",
    heading: "Your password was changed",
    lines: [
      `Hi ${u.nickname}, the password of your TOGETHER account was ${how === "reset" ? "reset with a link sent to this address" : "changed in Settings"} on ${new Date().toUTCString()}.`,
      how === "reset" ? "All devices were signed out." : "Your other devices were signed out.",
    ],
    action: { label: "Review your account", url: `${env.appUrl}/settings?tab=account` },
    note: "If this wasn't you, reset your password right away from the sign-in page and contact us.",
  }).catch((e) => { if (!(e instanceof MailError)) throw e; });
}

export async function signup(input: SignupInput, userAgent: string | null) {
  // The owner can pause new registrations in TOGETHER ADMIN (Platform Control).
  await assertRegistrationsOpen();
  await checkText(input.nickname, { context: "name", field: "nickname" });
  if (input.displayName) await checkText(input.displayName, { context: "name", field: "displayName" });
  // The age is calculated here from the date of birth; the policy of the
  // member's country decides the minimum age and whether a parent must consent.
  const policy = await asSystem((tx) => consentPolicyFor(tx, input.residenceCountry));
  const { age, tooYoung, needsGuardian, isMinor } = assessAge(input.birthDate, policy);
  if (tooYoung) throw badRequest(`You must be at least ${policy.minimumAge} to use TOGETHER.`, { birthDate: `You must be at least ${policy.minimumAge} years old` });
  if (needsGuardian) {
    const fields: Record<string, string> = {};
    if (!input.guardianEmail) fields.guardianEmail = `Under ${policy.consentAge}: a parent's or guardian's e-mail is required`;
    else if (input.guardianEmail.toLowerCase() === input.email.toLowerCase()) fields.guardianEmail = "Use your parent's or guardian's own e-mail";
    if (!input.guardianConfirmed) fields.guardianConfirmed = "Your parent or guardian must agree";
    if (Object.keys(fields).length) throw badRequest("A parent or guardian needs to agree first.", fields);
  }

  const firebase = firebaseEnabled() ? await withFirebase(() => firebaseSignup(input.email, input.password)) : null;
  let result;
  try {
  const providerCookie = firebase ? await withFirebase(() => firebaseCookie(firebase.idToken)) : undefined;
  result = await asSystem(async (tx) => {
    const [nick] = await tx`select 1 from public.profiles where lower(nickname) = lower(${input.nickname})`;
    if (nick) throw conflict("This nickname is taken.", { nickname: "This nickname is taken" });
    const [mail] = await tx`select 1 from public.users where lower(email) = lower(${input.email})`;
    if (mail) throw conflict("An account with this e-mail already exists. Sign in or reset your password.", { email: "Already registered" });

    const hash = firebase ? null : await hashPassword(input.password);
    const [user] = await tx<{ id: string }[]>`
      insert into public.users (email, password_hash, birth_date, terms_accepted_at, privacy_accepted_at, policy_version,
                                marketing_opt_in, guardian_email, residence_country, firebase_uid)
      values (${input.email}, ${hash}, ${input.birthDate}, now(), now(), ${POLICY_VERSION}, ${input.marketing},
              ${needsGuardian ? input.guardianEmail! : null}, ${input.residenceCountry}, ${firebase?.localId ?? null})
      returning id`;
    await tx`insert into public.profiles (user_id, nickname) values (${user.id}, ${input.nickname})`;
    // Safer defaults for minors: no city, no age, profile for friends only.
    await tx`
      insert into public.user_privacy_settings (user_id, show_city, show_age, profile_visibility, posts_visibility)
      values (${user.id}, ${!isMinor}, ${!isMinor}, ${isMinor ? "friends" : "everyone"}, ${"everyone"})`;
    if (input.displayName) await tx`update public.profiles set display_name = ${input.displayName} where user_id = ${user.id}`;
    const verify = firebase ? null : await issueEmailVerification(tx, user.id);
    const guardianToken = needsGuardian ? await openConsentRequest(tx, user.id, input.guardianEmail!, policy) : null;
    const session = await createSession(tx, user.id, userAgent, providerCookie);
    return { userId: user.id, verify, guardianToken, session };
  }); } catch (e) {
    // Compensate only for the Firebase identity created by this request. Never
    // delete an existing remote identity or link an existing member by email.
    if (firebase) await firebaseAuth().deleteUser(firebase.localId).catch(() => {});
    throw e;
  }

  // A failed delivery must not undo the account: the verification screen offers "send again".
  const mail = firebase
    ? await withFirebase(() => firebaseSendVerification(firebase.localId, firebase.idToken)).then(() => ({ delivered: true })).catch(() => null)
    : await sendVerificationEmail(input.email, input.displayName || input.nickname, result.verify!.token, result.verify!.code).catch(() => null);
  if (result.guardianToken && !firebase) {
    await sendGuardianEmail(input.guardianEmail!, input.nickname, age, policy.consentAge, result.guardianToken).catch((e) => console.error("[mail] guardian failed", e));
  }
  return { userId: result.userId, session: result.session, mailDelivered: mail?.delivered ?? false };
}

export async function login(email: string, password: string, userAgent: string | null) {
  if (firebaseEnabled()) {
    const identity = await withFirebase(() => firebaseLogin(email, password));
    const cookie = await withFirebase(() => firebaseCookie(identity.idToken));
    return asSystem(async tx => {
      const [user] = await tx<{ id: string; email: string; status: string }[]>`select id, email, status from public.users where firebase_uid = ${identity.uid} and deleted_at is null for update`;
      if (!user || user.email.toLowerCase() !== email.toLowerCase()) throw new ApiError(401, 'invalid_credentials', 'This Firebase identity is not linked to a TOGETHER account. Contact the operator if you are migrating an existing account.');
      if (user.status === 'banned') throw new ApiError(403, 'banned', 'This account is banned.');
      await tx`update public.users set email_verified_at = ${identity.emailVerified ? new Date() : null} where id = ${user.id}`;
      return { userId: user.id, session: await createSession(tx, user.id, userAgent, cookie) };
    });
  }
  const user = await asSystem(async (tx) => {
    const [u] = await tx<{ id: string; password_hash: string | null; status: string; status_reason: string | null }[]>`
      select id, password_hash, status, status_reason from public.users
       where lower(email) = lower(${email}) and deleted_at is null`;
    return u ?? null;
  });
  const ok = await verifyPassword(password, user?.password_hash ?? null);
  if (!user || !ok) throw new ApiError(401, "invalid_credentials", "E-mail or password is incorrect.");
  if (user.status === "banned") {
    throw new ApiError(403, "banned", `This account was banned for breaking the community guidelines.${user.status_reason ? ` Reason: ${user.status_reason}` : ""}`);
  }
  const upgradedHash = passwordNeedsUpgrade(user.password_hash) ? await hashPassword(password) : null;
  const session = await asSystem(async (tx) => {
    // A concurrent password reset must not be overwritten by a legacy-hash
    // upgrade or followed by a new session authenticated with the old password.
    const [current] = await tx`select id from public.users
      where id = ${user.id} and password_hash = ${user.password_hash} and deleted_at is null for update`;
    if (!current) throw new ApiError(401, "invalid_credentials", "E-mail or password is incorrect.");
    if (upgradedHash) await tx`update public.users set password_hash = ${upgradedHash} where id = ${user.id}`;
    return createSession(tx, user.id, userAgent);
  });
  return { userId: user.id, session };
}

export async function requestPasswordReset(email: string) {
  if (firebaseEnabled()) return withFirebase(() => firebaseSendReset(email));
  const found = await asSystem(async (tx) => {
    const [u] = await tx<{ id: string; nickname: string }[]>`
      select u.id, p.nickname from public.users u join public.profiles p on p.user_id = u.id
       where lower(u.email) = lower(${email}) and u.deleted_at is null and u.status <> 'banned'`;
    if (!u) return null;
    return { ...u, token: await issueToken(tx, u.id, "password_reset") };
  });
  // Same answer whether or not the account exists.
  if (!found) return;
  await sendMail({
    to: email,
    subject: "Reset your TOGETHER password",
    heading: `Hi ${found.nickname}`,
    lines: ["Someone asked to reset the password of your TOGETHER account. If it was you, choose a new password below. The link works for one hour.", "If it wasn't you, ignore this e-mail: your password stays the same."],
    action: { label: "CHOOSE A NEW PASSWORD", url: `${env.appUrl}/reset-password?token=${found.token}` },
    note: "The link works once and expires in one hour.",
  });
}

export async function resetPassword(token: string, password: string) {
  if (firebaseEnabled()) {
    const result = await withFirebase(() => firebaseResetPassword(token, password));
    const identity = await withFirebase(() => firebaseAuth().getUserByEmail(result.email));
    await asSystem(tx => tx`delete from public.sessions where user_id in (select id from public.users where firebase_uid = ${identity.uid})`);
    return;
  }
  const hash = await hashPassword(password);
  await asSystem(async (tx) => {
    const userId = await consumeToken(tx, token, "password_reset");
    if (!userId) throw badRequest("This reset link is invalid or has expired. Request a new one.");
    await tx`update public.users set password_hash = ${hash} where id = ${userId}`;
    // Signing everyone out protects the account if the old password leaked.
    await tx`delete from public.sessions where user_id = ${userId}`;
    return userId;
  }).then((userId) => sendPasswordChangedEmail(userId, "reset"));
}

export async function changePassword(userId: string, current: string, next: string, keepSessionId: string) {
  if (firebaseEnabled()) {
    const [user] = await asSystem(tx => tx<{ email: string; firebase_uid: string }[]>`select email, firebase_uid from public.users where id = ${userId}`);
    const identity = await withFirebase(() => firebaseLogin(user.email, current));
    if (identity.uid !== user.firebase_uid) throw badRequest('Your current password is incorrect.');
    await withFirebase(() => firebaseAuth().updateUser(identity.uid, { password: next }));
    await withFirebase(() => firebaseAuth().revokeRefreshTokens(identity.uid));
    const fresh = await withFirebase(() => firebaseLogin(user.email, next));
    const cookie = sealFirebaseSession(await withFirebase(() => firebaseCookie(fresh.idToken)));
    await asSystem(async tx => {
      await tx`delete from public.sessions where user_id = ${userId} and id <> ${keepSessionId}`;
      await tx`update public.sessions set firebase_session = ${cookie}, expires_at = now() + interval '14 days' where id = ${keepSessionId} and user_id = ${userId}`;
    });
    return;
  }
  const [row] = await asSystem((tx) => tx<{ password_hash: string }[]>`select password_hash from public.users where id = ${userId}`);
  if (!(await verifyPassword(current, row?.password_hash ?? null))) {
    throw badRequest("Your current password is incorrect.", { currentPassword: "Incorrect password" });
  }
  const hash = await hashPassword(next);
  await asSystem(async (tx) => {
    await tx`update public.users set password_hash = ${hash} where id = ${userId}`;
    await tx`delete from public.sessions where user_id = ${userId} and id <> ${keepSessionId}`;
  });
  await sendPasswordChangedEmail(userId, "changed");
}
