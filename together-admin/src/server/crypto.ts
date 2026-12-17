/**
 * Password hashing, TOTP (RFC 6238), secret encryption and token helpers.
 * No imports besides node:crypto, so the CLI scripts and tests can load this
 * file directly with Node's TypeScript support.
 */
import crypto from "node:crypto";

// ---------------------------------------------------------------- passwords
// scrypt with N=2^15, r=8, p=1 (≈32 MiB, ≈100 ms): format scrypt$N$r$p$salt$hash.
const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 64 };
const MAXMEM = 96 * 1024 * 1024;

function scrypt(password: string, salt: Buffer, N: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    crypto.scrypt(password.normalize("NFKC"), salt, keylen, { N, r, p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.keylen);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export function isPasswordHash(stored: string): boolean {
  return /^scrypt\$\d{4,7}\$\d{1,2}\$\d{1,2}\$[A-Za-z0-9_-]{16,}\$[A-Za-z0-9_-]{40,}$/.test(stored);
}

const DUMMY_SALT = crypto.randomBytes(16);

/** Constant-time check. An unknown or malformed hash still costs one scrypt run. */
export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (typeof password !== "string" || password.length === 0 || password.length > 256) return false;
  if (!stored || !isPasswordHash(stored)) {
    await scrypt(password, DUMMY_SALT, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.keylen);
    return false;
  }
  const [, n, r, p, salt, hash] = stored.split("$");
  const N = Number(n), R = Number(r), P = Number(p);
  if (N < 16384 || N > 1048576 || (N & (N - 1)) !== 0 || R < 8 || P < 1 || P > 4) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = await scrypt(password, Buffer.from(salt, "base64url"), N, R, P, expected.length);
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

const COMMON = ["666666", "123456", "password", "passwort", "qwertz", "qwerty", "together", "admin", "letmein", "welcome", "iloveyou", "000000", "111111"];

/** Why a password is not strong enough for production (empty list = fine). */
export function passwordProblems(password: string): string[] {
  const out: string[] = [];
  if (password.length < 14) out.push("Use at least 14 characters.");
  if (password.length > 256) out.push("Use at most 256 characters.");
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (classes < 3) out.push("Mix at least three of: lower case, upper case, digits, symbols.");
  if (new Set(password).size < 8) out.push("Use more different characters.");
  const lower = password.toLowerCase();
  if (COMMON.some((w) => lower.includes(w))) out.push("Don't use common words or the temporary password.");
  return out;
}

// ---------------------------------------------------------------- TOTP (RFC 6238, SHA-1, 30 s, 6 digits)
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("Invalid base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));
export const totpStep = (at = Date.now()) => Math.floor(at / 1000 / 30);

export function totpCode(secretB32: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", base32Decode(secretB32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const bin = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 1_000_000).padStart(6, "0");
}

/** The matching time step (±1 step of clock drift), or null. Steps ≤ lastStep are rejected (no replay). */
export function verifyTotp(secretB32: string, code: string, lastStep: number | null, at = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = totpStep(at);
  for (const step of [now, now - 1, now + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    const expected = Buffer.from(totpCode(secretB32, step));
    if (crypto.timingSafeEqual(expected, Buffer.from(code))) return step;
  }
  return null;
}

export function otpauthUri(secretB32: string, label = "TOGETHER ADMIN:owner") {
  return `otpauth://totp/${encodeURIComponent(label)}?secret=${secretB32}&issuer=${encodeURIComponent("TOGETHER ADMIN")}&algorithm=SHA1&digits=6&period=30`;
}

// ---------------------------------------------------------------- encryption (AES-256-GCM)
export function encryptSecret(plain: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${ct.toString("base64url")}`;
}

export function decryptSecret(box: string, key: Buffer): string {
  const [v, iv, tag, ct] = box.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unknown secret format");
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

// ---------------------------------------------------------------- tokens
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const hmac = (key: Buffer, data: string) => crypto.createHmac("sha256", key).update(data).digest("base64url");

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
