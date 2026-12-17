import "server-only";
import type { Tx } from "../db";
import { config, ConfigError } from "../env";
import { decryptSecret, isPasswordHash } from "../crypto";

/**
 * The one and only owner account. owner_admin.owner is a singleton (id = 1,
 * enforced by a CHECK constraint): there is no table of administrators, no
 * invitation, no role column, and nothing in the TOGETHER member account system
 * (users.role) is consulted. The row is created once from
 * ADMIN_OWNER_PASSWORD_HASH (a scrypt hash, never a plaintext password); after
 * that the database row is authoritative.
 */
export type OwnerRow = {
  admin_id: string;
  display_name: string;
  password_hash: string;
  password_changed_at: Date | null;
  totp_secret: string | null;
  totp_pending: string | null;
  totp_enabled_at: Date | null;
  totp_last_step: string | null;
  created_at: Date;
};

export async function getOwner(t: Tx): Promise<OwnerRow | null> {
  const [row] = await t<OwnerRow[]>`
    select admin_id, display_name, password_hash, password_changed_at, totp_secret, totp_pending, totp_enabled_at,
           totp_last_step::text as totp_last_step, created_at
    from owner_admin.owner where id = 1`;
  return row ?? null;
}

/** The owner row, created from ADMIN_OWNER_PASSWORD_HASH the first time. */
export async function ensureOwner(t: Tx): Promise<OwnerRow | null> {
  const existing = await getOwner(t);
  if (existing) return existing;
  const hash = config().bootstrapHash;
  if (!hash) return null;
  if (!isPasswordHash(hash)) throw new ConfigError("ADMIN_OWNER_PASSWORD_HASH is not a valid scrypt hash. Create it with npm run admin:setup (in .env files every $ must be written as \\$).");
  await t`insert into owner_admin.owner (id, password_hash) values (1, ${hash}) on conflict (id) do nothing`;
  return getOwner(t);
}

export function totpSecretOf(owner: OwnerRow): string | null {
  if (!owner.totp_secret) return null;
  return decryptSecret(owner.totp_secret, config().encryptionKey());
}

/** Things the owner should fix; shown in the console until they are fixed. */
export function ownerWarnings(owner: OwnerRow) {
  const out: { code: string; message: string }[] = [];
  if (!owner.password_changed_at) out.push({ code: "temporary_password", message: "You are signed in with the temporary development password. Set a strong password before going to production." });
  if (!owner.totp_enabled_at) out.push({ code: "no_2fa", message: "Two-factor authentication is off. It is required in production." });
  return out;
}
