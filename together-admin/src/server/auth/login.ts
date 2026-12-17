import "server-only";
import { tx, type Tx } from "../db";
import { config, ConfigError } from "../env";
import { passwordProblems, verifyPassword, verifyTotp } from "../crypto";
import { audit, authEvent } from "../audit";
import { AdminError } from "../http";
import { checkLock, clearFailures, registerFailure } from "./throttle";
import { ensureOwner, getOwner, ownerWarnings, totpSecretOf } from "./owner";
import { createSession, revokeSession, type Session } from "./session";

type Client = { ip: string; ua: string };

const minutesUntil = (d: Date) => Math.max(1, Math.ceil((d.getTime() - Date.now()) / 60_000));

function lockedError(until: Date, scope: "ip" | "global") {
  const retryAfter = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000));
  return new AdminError(
    429,
    "locked",
    scope === "global"
      ? `Sign-in is paused for ${minutesUntil(until)} min after too many failed attempts.`
      : `Too many failed attempts. Try again in ${minutesUntil(until)} min.`,
    undefined,
    { retryAfter },
  );
}

async function refuseIfLocked(t: Tx, c: Client, stage: string) {
  const lock = await checkLock(t, c.ip);
  if (lock.locked) {
    await authEvent(t, "login_blocked", { ip: c.ip, userAgent: c.ua, detail: { stage, scope: lock.scope } });
    return lockedError(lock.until, lock.scope);
  }
  return null;
}

/** Records a failure (in its own transaction, so it sticks) and returns the error to show. */
async function fail(c: Client, kind: "login_failure" | "mfa_failure" | "step_up_failure", message: string, code: string, sessionId?: string) {
  const r = await tx(async (t) => {
    const res = await registerFailure(t, c.ip);
    await authEvent(t, kind, { ip: c.ip, userAgent: c.ua, sessionId, detail: { attemptsLeft: res.attemptsLeft } });
    if (res.lockedUntil) await authEvent(t, "lockout", { ip: c.ip, userAgent: c.ua, detail: { scope: res.scope, until: res.lockedUntil.toISOString() } });
    return res;
  });
  if (r.lockedUntil && r.scope) return lockedError(r.lockedUntil, r.scope);
  return new AdminError(401, code, message, undefined, { attemptsLeft: r.attemptsLeft });
}

/**
 * Step 1: the password. On success with 2FA enabled, returns a short-lived
 * "mfa" session; without 2FA (development only) a full session.
 */
export async function passwordStep(password: string, c: Client): Promise<{ token: string; session: Session; next: "mfa" | "done" }> {
  const cfg = config();
  if (cfg.production && !cfg.adminUrl.startsWith("https://")) throw new ConfigError("In production ADMIN_URL must be the https:// address of the admin.");
  const blocked = await tx((t) => refuseIfLocked(t, c, "password"));
  if (blocked) throw blocked;
  const owner = await tx((t) => ensureOwner(t));
  const ok = await verifyPassword(password, owner?.password_hash);
  if (!owner && !ok) {
    // No owner provisioned: still counts as a failure, and says nothing about why.
    await tx((t) => authEvent(t, "login_refused", { ip: c.ip, userAgent: c.ua, detail: { reason: "owner_not_provisioned" } }));
  }
  if (!ok || !owner) throw await fail(c, "login_failure", "Incorrect password.", "invalid_password");

  if (cfg.production) {
    if (passwordProblems(password).length) {
      await tx((t) => authEvent(t, "login_refused", { ip: c.ip, userAgent: c.ua, detail: { reason: "weak_password_in_production" } }));
      throw new AdminError(403, "weak_password", "This password is not allowed in production. Set a strong one on the server with: npm run admin:owner -- set-password");
    }
    if (!owner.totp_enabled_at) {
      await tx((t) => authEvent(t, "login_refused", { ip: c.ip, userAgent: c.ua, detail: { reason: "2fa_not_enabled" } }));
      throw new AdminError(403, "mfa_setup_required", "Two-factor authentication is required in production. Enable it on the server with: npm run admin:owner -- enable-2fa");
    }
  }

  return tx(async (t) => {
    await clearFailures(t, c.ip);
    const stage = owner.totp_enabled_at ? "mfa" : "active";
    const { token, session } = await createSession(t, stage, c.ip, c.ua);
    await authEvent(t, stage === "mfa" ? "login_password_ok" : "login_success", { ip: c.ip, userAgent: c.ua, sessionId: session.id, detail: { mfa: stage === "mfa" } });
    if (stage === "active") await audit(t, { adminId: owner.admin_id, action: "auth.login", metadata: { mfa: false }, ip: c.ip });
    return { token, session, next: stage === "mfa" ? "mfa" : "done" };
  });
}

/** Step 2: the 6-digit code. Replaces the mfa session with a new full session (new token). */
export async function mfaStep(mfaSession: Session, code: string, c: Client): Promise<{ token: string; session: Session }> {
  const blocked = await tx((t) => refuseIfLocked(t, c, "mfa"));
  if (blocked) throw blocked;
  const owner = await tx((t) => getOwner(t));
  const secret = owner ? totpSecretOf(owner) : null;
  if (!owner || !secret) throw new AdminError(400, "mfa_not_enabled", "Two-factor authentication is not enabled.");
  const step = verifyTotp(secret, code.replace(/\s/g, ""), owner.totp_last_step === null ? null : Number(owner.totp_last_step));
  if (step === null) throw await fail(c, "mfa_failure", "That code is not valid. Use the current code from your authenticator app.", "invalid_code", mfaSession.id);
  return tx(async (t) => {
    // Each code works once: the step is stored and older/equal steps are refused.
    const used = await t`update owner_admin.owner set totp_last_step = ${step} where id = 1 and (totp_last_step is null or totp_last_step < ${step}) returning id`;
    if (!used.length) throw new AdminError(401, "invalid_code", "That code was already used. Wait for the next one.");
    if (!(await revokeSession(t, mfaSession.id, "mfa_completed"))) throw new AdminError(401, "unauthorized", "Sign in again.");
    await clearFailures(t, c.ip);
    const next = await createSession(t, "active", c.ip, c.ua);
    await authEvent(t, "mfa_success", { ip: c.ip, userAgent: c.ua, sessionId: next.session.id });
    await authEvent(t, "login_success", { ip: c.ip, userAgent: c.ua, sessionId: next.session.id, detail: { mfa: true } });
    await audit(t, { adminId: owner.admin_id, action: "auth.login", metadata: { mfa: true }, ip: c.ip });
    return next;
  });
}

/**
 * Re-entering the password for dangerous actions (deploys, rollbacks, password
 * and 2FA changes). Failures count towards the sign-in lockout.
 */
export async function requireStepUp(password: string | undefined, c: Client) {
  const blocked = await tx((t) => refuseIfLocked(t, c, "step_up"));
  if (blocked) throw blocked;
  const owner = await tx((t) => getOwner(t));
  if (!password || !owner || !(await verifyPassword(password, owner.password_hash))) {
    throw await fail(c, "step_up_failure", "The password is not correct.", "step_up_failed");
  }
  return owner;
}

export async function sessionInfo(session: Session) {
  const owner = await tx((t) => getOwner(t));
  return {
    stage: session.stage,
    owner: owner ? { displayName: owner.display_name, adminId: owner.admin_id, twoFactor: !!owner.totp_enabled_at, passwordChangedAt: owner.password_changed_at?.toISOString() ?? null } : null,
    expiresAt: session.expiresAt,
    idleExpiresAt: session.idleExpiresAt,
    warnings: owner ? ownerWarnings(owner) : [],
    production: config().production,
  };
}
