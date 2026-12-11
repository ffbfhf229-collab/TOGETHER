import "server-only";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { env } from "./env";

const scrypt = promisify(crypto.scrypt) as (pw: crypto.BinaryLike, salt: crypto.BinaryLike, len: number, opts: crypto.ScryptOptions) => Promise<Buffer>;

// OWASP's scrypt baseline: about 128 MiB per concurrent hash operation.
// Existing hashes retain their own parameters and upgrade after a valid login.
const N = 131072, R = 8, P = 1, KEYLEN = 64;

export function passwordNeedsUpgrade(stored: string | null): boolean {
  const [, n, r, p] = (stored ?? "").split("$");
  return Number(n) < N || Number(r) < R || Number(p) < P;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P, maxmem: 128 * N * R * 2 });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  // Always do the work, even without a stored hash, so timing doesn't reveal
  // whether an account exists.
  const parts = (stored ?? `scrypt$${N}$${R}$${P}$AAAAAAAAAAAAAAAAAAAAAA==$` + "A".repeat(86) + "==").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, "base64");
  const key = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: 128 * Number(n) * Number(r) * 2,
  });
  return stored !== null && expected.length === key.length && crypto.timingSafeEqual(expected, key);
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
export const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
export const hmac = (value: string) => crypto.createHmac("sha256", env.sessionSecret).update(value).digest("hex");

/** AES-256-GCM for verification documents: iv(12) | tag(16) | ciphertext. */
export function encrypt(data: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", env.documentKey, iv);
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function decrypt(blob: Buffer): Buffer {
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", env.documentKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]);
}
