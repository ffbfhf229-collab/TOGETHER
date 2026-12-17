import "server-only";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { cose, decodeCredentialPublicKey } from "@simplewebauthn/server/helpers";
import { asSystem, type Tx } from "./db";
import { ApiError, badRequest, notFound } from "./errors";
import { createSession, type SessionUser } from "./auth";
import { env } from "./env";
import { audit, notify } from "./notify";
import { sha256 } from "./crypto";
import { sendMail } from "./mail";
import { firebaseEnabled } from "./firebase";

/**
 * Passkeys (WebAuthn): Face ID, Touch ID, Windows Hello, Android screen lock or a security key.
 *
 * The device keeps the private key and checks the fingerprint, face or PIN itself. TOGETHER only
 * stores the credential ID, the public key, a signature counter and transport hints, never any
 * biometric data. Passwords keep working: a passkey is an extra way in, and the password (and
 * its reset) stays the recovery path. Verification is done by @simplewebauthn/server.
 */

const CHALLENGE_TTL_MIN = 5;
/** How long a fresh confirmation (password or passkey) unlocks sensitive actions. */
export const REAUTH_WINDOW_MIN = 10;
const MAX_PASSKEYS = 10;

function relyingParty() {
  const url = new URL(env.appUrl);
  return { rpID: url.hostname, origin: url.origin, rpName: "TOGETHER" };
}

export function passkeysAvailable() {
  // Firebase-backed sign-in keeps its own session cookie; passkeys are only wired to TOGETHER's own sessions.
  return !firebaseEnabled();
}

function assertAvailable() {
  if (!passkeysAvailable()) throw new ApiError(503, "passkeys_unavailable", "Passkeys aren't available on this server yet.");
}

type PasskeyRow = {
  id: string;
  user_id: string;
  credential_id: string;
  public_key: Buffer;
  algorithm: number;
  sign_count: string | number;
  transports: string[];
  name: string;
  backed_up: boolean;
  created_at: Date;
  last_used_at: Date | null;
};

export type PasskeyItem = { id: string; name: string; backedUp: boolean; createdAt: string; lastUsedAt: string | null };

const toItem = (r: PasskeyRow): PasskeyItem => ({
  id: r.id,
  name: r.name,
  backedUp: r.backed_up,
  createdAt: r.created_at.toISOString(),
  lastUsedAt: r.last_used_at?.toISOString() ?? null,
});

export async function listPasskeys(userId: string): Promise<PasskeyItem[]> {
  const rows = await asSystem((tx) => tx<PasskeyRow[]>`select * from public.passkeys where user_id = ${userId} order by created_at`);
  return rows.map(toItem);
}

async function saveChallenge(tx: Tx, purpose: "register" | "login" | "reauth", challenge: string, userId: string | null) {
  await tx`delete from public.webauthn_challenges where expires_at < now() - interval '1 hour'`;
  const [row] = await tx<{ id: string }[]>`
    insert into public.webauthn_challenges (user_id, purpose, challenge, expires_at)
    values (${userId}, ${purpose}, ${challenge}, now() + make_interval(mins => ${CHALLENGE_TTL_MIN}))
    returning id`;
  return row.id;
}

/** Takes a challenge exactly once. */
async function takeChallenge(tx: Tx, id: string, purpose: string, userId: string | null) {
  const [row] = await tx<{ challenge: string }[]>`
    update public.webauthn_challenges set used_at = now()
     where id = ${id} and purpose = ${purpose} and used_at is null and expires_at > now()
       and user_id is not distinct from ${userId}
    returning challenge`;
  if (!row) throw badRequest("This passkey request expired. Try again.");
  return row.challenge;
}

const uuidRe = /^[0-9a-f-]{36}$/i;

// ─── Registration (signed in) ───────────────────────────────────────────────

export async function registrationOptions(user: SessionUser) {
  assertAvailable();
  const { rpID, rpName } = relyingParty();
  return asSystem(async (tx) => {
    const existing = await tx<{ credential_id: string; transports: string[] }[]>`
      select credential_id, transports from public.passkeys where user_id = ${user.id}`;
    if (existing.length >= MAX_PASSKEYS) throw badRequest(`You can save up to ${MAX_PASSKEYS} passkeys. Remove one first.`);
    const [u] = await tx<{ email: string; nickname: string; display_name: string }[]>`
      select u.email, p.nickname, p.display_name from public.users u join public.profiles p on p.user_id = u.id where u.id = ${user.id}`;
    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: u?.email ?? user.id,
      userDisplayName: u?.display_name ?? u?.nickname ?? "TOGETHER member",
      userID: new TextEncoder().encode(user.id),
      attestationType: "none",
      excludeCredentials: existing.map((c) => ({ id: c.credential_id, transports: c.transports as AuthenticatorTransportFuture[] })),
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      supportedAlgorithmIDs: [-7, -8, -257],
    });
    const challengeId = await saveChallenge(tx, "register", options.challenge, user.id);
    return { challengeId, options };
  });
}

export async function registerPasskey(user: SessionUser, challengeId: string, response: RegistrationResponseJSON, name: string | undefined, ip: string | null) {
  assertAvailable();
  if (!uuidRe.test(challengeId)) throw badRequest("This passkey request expired. Try again.");
  const { rpID, origin } = relyingParty();
  const expectedChallenge = await asSystem((tx) => takeChallenge(tx, challengeId, "register", user.id));
  let verification;
  try {
    verification = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  } catch {
    throw badRequest("Your device's answer couldn't be verified. Try again.");
  }
  if (!verification.verified || !verification.registrationInfo) throw badRequest("Your device's answer couldn't be verified. Try again.");
  const { credential, credentialBackedUp } = verification.registrationInfo;
  const alg = Number(decodeCredentialPublicKey(credential.publicKey).get(cose.COSEKEYS.alg));
  if (![-7, -8, -257].includes(alg)) throw badRequest("This passkey type isn't supported.");
  const label = (name?.trim() || defaultName(response)).slice(0, 60);
  const item = await asSystem(async (tx) => {
    const [taken] = await tx`select 1 from public.passkeys where credential_id = ${credential.id}`;
    if (taken) throw new ApiError(409, "conflict", "This passkey is already saved.");
    const [row] = await tx<PasskeyRow[]>`
      insert into public.passkeys (user_id, credential_id, public_key, algorithm, sign_count, transports, name, backed_up)
      values (${user.id}, ${credential.id}, ${Buffer.from(credential.publicKey)}, ${alg}, ${credential.counter},
              ${(credential.transports ?? []) as string[]}::text[], ${label}, ${credentialBackedUp})
      returning *`;
    await securityEvent(tx, user.id, "passkey_added", { name: label }, ip);
    return toItem(row);
  });
  await securityMail(user.id, "A passkey was added to your TOGETHER account", [
    `A new passkey ("${item.name}") can now sign in to your account.`,
    "If this wasn't you, remove it under Settings → Security and change your password.",
  ]);
  return item;
}

function defaultName(r: RegistrationResponseJSON) {
  const t = r.response.transports ?? [];
  if (t.includes("internal") || t.includes("hybrid")) return "This device";
  if (t.includes("usb") || t.includes("nfc") || t.includes("ble")) return "Security key";
  return "Passkey";
}

export async function renamePasskey(userId: string, id: string, name: string) {
  const n = await asSystem((tx) => tx`update public.passkeys set name = ${name} where id = ${id} and user_id = ${userId}`);
  if (!n.count) throw notFound("Passkey not found.");
}

/** Removing a passkey needs a fresh confirmation, so a stolen session can't quietly lock the owner out. */
export async function removePasskey(user: SessionUser, id: string, ip: string | null) {
  await assertRecentReauth(user);
  const removed = await asSystem(async (tx) => {
    const [row] = await tx<{ name: string }[]>`delete from public.passkeys where id = ${id} and user_id = ${user.id} returning name`;
    if (!row) throw notFound("Passkey not found.");
    await securityEvent(tx, user.id, "passkey_removed", { name: row.name }, ip);
    return row.name;
  });
  await securityMail(user.id, "A passkey was removed from your TOGETHER account", [
    `The passkey "${removed}" can no longer sign in to your account.`,
    "If this wasn't you, change your password and sign out other devices under Settings → Security.",
  ]);
}

// ─── Sign-in (signed out) ───────────────────────────────────────────────────

export async function loginOptions() {
  assertAvailable();
  const { rpID } = relyingParty();
  // Discoverable credentials: the device offers the member's passkeys, so no e-mail is needed (and none is revealed).
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required", allowCredentials: [] });
  const challengeId = await asSystem((tx) => saveChallenge(tx, "login", options.challenge, null));
  return { challengeId, options };
}

async function verifyAssertion(tx: Tx, response: AuthenticationResponseJSON, expectedChallenge: string, userId?: string) {
  const { rpID, origin } = relyingParty();
  const [pk] = await tx<PasskeyRow[]>`select * from public.passkeys where credential_id = ${response.id} for update`;
  if (!pk || (userId && pk.user_id !== userId)) throw new ApiError(401, "invalid_credentials", "This passkey isn't linked to a TOGETHER account.");
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: pk.credential_id, publicKey: new Uint8Array(pk.public_key), counter: Number(pk.sign_count), transports: pk.transports as AuthenticatorTransportFuture[] },
    });
  } catch {
    throw new ApiError(401, "invalid_credentials", "Your passkey couldn't be verified.");
  }
  if (!result.verified) throw new ApiError(401, "invalid_credentials", "Your passkey couldn't be verified.");
  await tx`update public.passkeys set sign_count = ${result.authenticationInfo.newCounter}, last_used_at = now(),
                                      backed_up = ${result.authenticationInfo.credentialBackedUp} where id = ${pk.id}`;
  return pk;
}

export async function loginWithPasskey(challengeId: string, response: AuthenticationResponseJSON, userAgent: string | null, ip: string | null) {
  assertAvailable();
  if (!uuidRe.test(challengeId)) throw badRequest("This passkey request expired. Try again.");
  return asSystem(async (tx) => {
    const expectedChallenge = await takeChallenge(tx, challengeId, "login", null);
    const pk = await verifyAssertion(tx, response, expectedChallenge);
    const [u] = await tx<{ status: string; status_reason: string | null }[]>`
      select status, status_reason from public.users where id = ${pk.user_id} and deleted_at is null`;
    if (!u) throw new ApiError(401, "invalid_credentials", "This passkey isn't linked to a TOGETHER account.");
    if (u.status === "banned") throw new ApiError(403, "banned", `This account was banned for breaking the community guidelines.${u.status_reason ? ` Reason: ${u.status_reason}` : ""}`);
    const session = await createSession(tx, pk.user_id, userAgent);
    // A passkey sign-in is itself a fresh confirmation.
    await tx`update public.sessions set reauth_at = now() where id = ${sha256(session)}`;
    await securityEvent(tx, pk.user_id, "passkey_login", { name: pk.name, device: userAgent?.slice(0, 120) ?? null }, ip);
    return { userId: pk.user_id, session };
  });
}

// ─── Step-up confirmation ───────────────────────────────────────────────────

export async function reauthOptions(user: SessionUser) {
  assertAvailable();
  const { rpID } = relyingParty();
  return asSystem(async (tx) => {
    const keys = await tx<{ credential_id: string; transports: string[] }[]>`select credential_id, transports from public.passkeys where user_id = ${user.id}`;
    if (!keys.length) throw badRequest("You have no passkeys yet. Confirm with your password instead.");
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "required",
      allowCredentials: keys.map((k) => ({ id: k.credential_id, transports: k.transports as AuthenticatorTransportFuture[] })),
    });
    const challengeId = await saveChallenge(tx, "reauth", options.challenge, user.id);
    return { challengeId, options };
  });
}

export async function reauthWithPasskey(user: SessionUser, challengeId: string, response: AuthenticationResponseJSON) {
  assertAvailable();
  if (!uuidRe.test(challengeId)) throw badRequest("This passkey request expired. Try again.");
  await asSystem(async (tx) => {
    const expectedChallenge = await takeChallenge(tx, challengeId, "reauth", user.id);
    await verifyAssertion(tx, response, expectedChallenge, user.id);
    await tx`update public.sessions set reauth_at = now() where id = ${user.sessionId}`;
  });
}

export async function markReauthenticated(user: SessionUser) {
  await asSystem((tx) => tx`update public.sessions set reauth_at = now() where id = ${user.sessionId}`);
}

export async function assertRecentReauth(user: SessionUser) {
  const [s] = await asSystem((tx) => tx<{ fresh: boolean }[]>`
    select coalesce(reauth_at > now() - make_interval(mins => ${REAUTH_WINDOW_MIN}), false) as fresh
      from public.sessions where id = ${user.sessionId}`);
  if (!s?.fresh) throw new ApiError(401, "reauth_required", "Please confirm it's you first (password or passkey).");
}

// ─── Notices ────────────────────────────────────────────────────────────────

async function securityEvent(tx: Tx, userId: string, kind: "passkey_added" | "passkey_removed" | "passkey_login", data: Record<string, unknown>, ip: string | null) {
  void ip; // Only the hashed address is kept, by the rate limiter. Nothing here stores it.
  await notify(tx, { userId, type: "account_status", entityType: "user", entityId: userId, data: { kind, ...data } });
  await audit(tx, userId, kind, { type: "user", id: userId }, { name: (data.name as string) ?? null });
}

async function securityMail(userId: string, subject: string, lines: string[]) {
  const [u] = await asSystem((tx) => tx<{ email: string; nickname: string }[]>`
    select u.email, p.nickname from public.users u join public.profiles p on p.user_id = u.id where u.id = ${userId}`);
  if (!u) return;
  await sendMail({ to: u.email, subject, heading: `Hi ${u.nickname}`, lines, action: { label: "REVIEW SECURITY", url: `${env.appUrl}/settings?tab=sessions` } }).catch((e) =>
    console.error("[mail] passkey notice failed", e instanceof Error ? e.message : "error"),
  );
}

