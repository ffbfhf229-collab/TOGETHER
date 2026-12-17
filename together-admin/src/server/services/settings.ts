import "server-only";
import { z } from "zod";
import { tx } from "../db";
import { audit, authEvent } from "../audit";
import { config, productionRules } from "../env";
import { AdminError, conflict } from "../http";
import { requireStepUp } from "../auth/login";
import { getOwner, totpSecretOf } from "../auth/owner";
import { revokeAllSessions } from "../auth/session";
import { decryptSecret, encryptSecret, hashPassword, newTotpSecret, otpauthUri, passwordProblems, verifyPassword, verifyTotp } from "../crypto";

/**
 * The owner's own credentials. Every change needs the current password
 * (step-up); turning 2FA off or replacing it also needs a current code.
 * Changing the password or 2FA ends every other session.
 */

type Actor = { adminId: string; ip: string; ua: string; sessionId: string };

const code = z.string().trim().regex(/^\d{3}\s?\d{3}$/, "Enter the 6-digit code.");

export const passwordBody = z
  .object({
    current: z.string().min(1, "Enter your current password.").max(200),
    next: z.string().max(200, "At most 200 characters."),
    confirm: z.string().max(200),
  })
  .strict()
  .superRefine((b, ctx) => {
    const problems = passwordProblems(b.next);
    if (problems.length) ctx.addIssue({ code: "custom", path: ["next"], message: problems.join(" ") });
    if (b.next !== b.confirm) ctx.addIssue({ code: "custom", path: ["confirm"], message: "The passwords do not match." });
  });

export async function changePassword(body: z.infer<typeof passwordBody>, actor: Actor) {
  const owner = await requireStepUp(body.current, actor);
  if (await verifyPassword(body.next, owner.password_hash)) throw new AdminError(400, "same_password", "Choose a password you have not used here.", { next: "Same as the current password" });
  const hash = await hashPassword(body.next);
  return tx(async (t) => {
    await t`update owner_admin.owner set password_hash = ${hash}, password_changed_at = now(), updated_at = now() where id = 1`;
    const ended = await revokeAllSessions(t, "password_changed", actor.sessionId);
    await authEvent(t, "password_changed", { ip: actor.ip, userAgent: actor.ua, sessionId: actor.sessionId, detail: { otherSessionsEnded: ended } });
    await audit(t, { adminId: actor.adminId, action: "settings.password_change", targetType: "owner", targetId: actor.adminId, metadata: { otherSessionsEnded: ended }, ip: actor.ip });
    return { otherSessionsEnded: ended };
  });
}

export const twoFactorStartBody = z.object({ password: z.string().min(1, "Enter your password.").max(200), code: code.optional() }).strict();

/** Step 1: a new secret, kept encrypted as pending until a code from it is confirmed. */
export async function startTwoFactor(body: z.infer<typeof twoFactorStartBody>, actor: Actor) {
  const owner = await requireStepUp(body.password, actor);
  const current = totpSecretOf(owner);
  if (current) {
    // Replacing 2FA needs a code from the current authenticator.
    if (!body.code || verifyTotp(current, body.code.replace(/\s/g, ""), owner.totp_last_step === null ? null : Number(owner.totp_last_step)) === null) {
      throw new AdminError(400, "invalid_code", "Enter a current code from your existing authenticator to replace it.", { code: "Not valid" });
    }
  }
  const secret = newTotpSecret();
  await tx(async (t) => {
    await t`update owner_admin.owner set totp_pending = ${encryptSecret(secret, config().encryptionKey())}, updated_at = now() where id = 1`;
    await audit(t, { adminId: actor.adminId, action: "settings.2fa_setup_started", targetType: "owner", targetId: actor.adminId, metadata: { replacing: !!current }, ip: actor.ip });
  });
  // Shown once to the owner so they can add it to an authenticator app; never logged.
  return { secret, uri: otpauthUri(secret) };
}

export const twoFactorConfirmBody = z.object({ code }).strict();

export async function confirmTwoFactor(body: z.infer<typeof twoFactorConfirmBody>, actor: Actor) {
  return tx(async (t) => {
    const owner = await getOwner(t);
    if (!owner?.totp_pending) throw conflict("Start the setup again.", "no_pending_setup");
    const secret = decryptSecret(owner.totp_pending, config().encryptionKey());
    const step = verifyTotp(secret, body.code.replace(/\s/g, ""), null);
    if (step === null) throw new AdminError(400, "invalid_code", "That code does not match. Check the time on your phone and try the current code.", { code: "Not valid" });
    await t`update owner_admin.owner set totp_secret = totp_pending, totp_pending = null, totp_enabled_at = now(), totp_last_step = ${step}, updated_at = now() where id = 1`;
    const ended = await revokeAllSessions(t, "2fa_changed", actor.sessionId);
    await authEvent(t, "totp_enabled", { ip: actor.ip, userAgent: actor.ua, sessionId: actor.sessionId, detail: { otherSessionsEnded: ended } });
    await audit(t, { adminId: actor.adminId, action: "settings.2fa_enabled", targetType: "owner", targetId: actor.adminId, metadata: { otherSessionsEnded: ended }, ip: actor.ip });
    return { enabled: true, otherSessionsEnded: ended };
  });
}

export const twoFactorDisableBody = z.object({ password: z.string().min(1, "Enter your password.").max(200), code }).strict();

export async function disableTwoFactor(body: z.infer<typeof twoFactorDisableBody>, actor: Actor) {
  if (productionRules()) throw new AdminError(403, "required_in_production", "Two-factor authentication is required in production. To replace a lost device, use npm run admin:owner -- disable-2fa on the server.");
  const owner = await requireStepUp(body.password, actor);
  const secret = totpSecretOf(owner);
  if (!secret) throw conflict("Two-factor authentication is already off.", "unchanged");
  if (verifyTotp(secret, body.code.replace(/\s/g, ""), owner.totp_last_step === null ? null : Number(owner.totp_last_step)) === null) {
    throw new AdminError(400, "invalid_code", "That code is not valid.", { code: "Not valid" });
  }
  return tx(async (t) => {
    await t`update owner_admin.owner set totp_secret = null, totp_pending = null, totp_enabled_at = null, updated_at = now() where id = 1`;
    await authEvent(t, "totp_disabled", { ip: actor.ip, userAgent: actor.ua, sessionId: actor.sessionId });
    await audit(t, { adminId: actor.adminId, action: "settings.2fa_disabled", targetType: "owner", targetId: actor.adminId, ip: actor.ip });
    return { enabled: false };
  });
}

export const profileBody = z.object({ displayName: z.string().trim().min(1, "Required.").max(60, "At most 60 characters.") }).strict();

export async function updateProfile(body: z.infer<typeof profileBody>, actor: Actor) {
  return tx(async (t) => {
    await t`update owner_admin.owner set display_name = ${body.displayName}, updated_at = now() where id = 1`;
    await audit(t, { adminId: actor.adminId, action: "settings.profile_update", targetType: "owner", targetId: actor.adminId, metadata: { displayName: body.displayName }, ip: actor.ip });
    return { displayName: body.displayName };
  });
}
