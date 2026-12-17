import 'server-only';
import { firebaseEnabled, FirebaseError } from './firebase-provider.mjs';
import { ApiError } from './errors';
import crypto from 'node:crypto';
import { env } from './env';
export { firebaseEnabled };

// Separate key/context from private documents. Only encrypted Firebase session
// cookies are persisted; passwords and ID/refresh tokens are never persisted.
const key = () => Buffer.from(crypto.hkdfSync('sha256', env.sessionSecret, 'together', 'firebase-session-v1', 32));
export function sealFirebaseSession(value: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64');
}
export function openFirebaseSession(value: string) {
  const bytes = Buffer.from(value, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}
export async function withFirebase<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (error) {
    const code = error instanceof FirebaseError ? error.code : '';
    if (code === 'EMAIL_EXISTS') throw new ApiError(409, 'email_exists', 'An account with this email already exists. Sign in or reset your password.');
    if (['INVALID_LOGIN_CREDENTIALS','EMAIL_NOT_FOUND','INVALID_PASSWORD'].includes(code)) throw new ApiError(401, 'invalid_credentials', 'E-mail or password is incorrect.');
    if (code === 'USER_DISABLED') throw new ApiError(403, 'disabled', 'This account is disabled.');
    if (code === 'TOO_MANY_ATTEMPTS_TRY_LATER') throw new ApiError(429, 'rate_limited', 'Too many attempts. Please try again later.');
    if (['INVALID_OOB_CODE','EXPIRED_OOB_CODE'].includes(code)) throw new ApiError(400, 'invalid_link', 'This link is invalid or has expired. Request a new one.');
    if (code === 'WEAK_PASSWORD') throw new ApiError(400, 'weak_password', 'Choose a stronger password.');
    throw new ApiError(503, 'auth_unavailable', 'Authentication is temporarily unavailable. Please try again.');
  }
}
