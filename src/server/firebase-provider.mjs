// Server-only provider adapter, also used by the hosted startup checks.
// Never import this file from a Client Component. No provider token is returned
// by an application route or stored in browser localStorage.
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export const firebaseEnabled = () => process.env.AUTH_PROVIDER === 'firebase';
const SESSION_MS = 14 * 86400_000;
export class FirebaseError extends Error {
  constructor(code, status = 400) { super('Authentication provider request failed.'); this.code = code; this.status = status; }
}
export function firebaseAuth() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId || !process.env.FIREBASE_API_KEY) throw new FirebaseError('configuration', 503);
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (emulator && (process.env.NODE_ENV === 'production' || !/^127\.0\.0\.1:\d+$/.test(emulator))) throw new FirebaseError('configuration', 503);
  const existing = getApps().find(app => app.name === 'together-auth');
  if (existing) return getAuth(existing);
  let credential;
  if (!emulator) {
    let account;
    try { account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || ''); } catch { throw new FirebaseError('configuration', 503); }
    if (account.project_id !== projectId || !account.private_key || !account.client_email) throw new FirebaseError('configuration', 503);
    credential = cert(account);
  }
  return getAuth(initializeApp({ projectId, ...(credential ? { credential } : {}) }, 'together-auth'));
}
async function request(method, body) {
  firebaseAuth(); // validates the project and emulator guard even for REST calls
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const base = host ? `http://${host}/identitytoolkit.googleapis.com/v1` : 'https://identitytoolkit.googleapis.com/v1';
  let response;
  try {
    response = await fetch(`${base}/accounts:${method}?key=${encodeURIComponent(process.env.FIREBASE_API_KEY)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
  } catch { throw new FirebaseError('unavailable', 503); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const raw = String(result.error?.message || '').split(' : ')[0];
    // Whitelist codes: never forward provider response bodies, URLs or secrets.
    const code = ['EMAIL_EXISTS','INVALID_LOGIN_CREDENTIALS','EMAIL_NOT_FOUND','INVALID_PASSWORD','USER_DISABLED',
      'TOO_MANY_ATTEMPTS_TRY_LATER','INVALID_OOB_CODE','EXPIRED_OOB_CODE','WEAK_PASSWORD'].find(c => raw.startsWith(c)) || 'unavailable';
    throw new FirebaseError(code, response.status >= 500 ? 503 : 400);
  }
  return result;
}
export const firebaseSignup = (email, password) => request('signUp', { email, password, returnSecureToken: true });
export async function firebaseLogin(email, password) {
  const result = await request('signInWithPassword', { email, password, returnSecureToken: true });
  const claims = await firebaseAuth().verifyIdToken(result.idToken, true);
  return { uid: claims.uid, idToken: result.idToken, emailVerified: claims.email_verified === true };
}
export const firebaseCookie = idToken => firebaseAuth().createSessionCookie(idToken, { expiresIn: SESSION_MS });
export async function firebaseCheckCookie(cookie) {
  const claims = await firebaseAuth().verifySessionCookie(cookie);
  const identity = await firebaseAuth().getUser(claims.uid);
  if (identity.disabled || claims.auth_time < Math.floor(new Date(identity.tokensValidAfterTime).getTime() / 1000)) {
    throw new FirebaseError('SESSION_REVOKED', 401);
  }
  return { claims, identity };
}
export async function firebaseSendVerification(uid, idToken) {
  if (!idToken) {
    const custom = await firebaseAuth().createCustomToken(uid);
    idToken = (await request('signInWithCustomToken', { token: custom, returnSecureToken: true })).idToken;
  }
  await request('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken, continueUrl: `${process.env.APP_URL || process.env.RENDER_EXTERNAL_URL}/verify-email` });
}
export async function firebaseSendReset(email) {
  try { await request('sendOobCode', { requestType: 'PASSWORD_RESET', email, continueUrl: `${process.env.APP_URL || process.env.RENDER_EXTERNAL_URL}/login` }); }
  catch (e) { if (e.code !== 'EMAIL_NOT_FOUND') throw e; }
}
export const firebaseApplyVerification = oobCode => request('update', { oobCode });
export const firebaseResetPassword = (oobCode, newPassword) => request('resetPassword', { oobCode, newPassword });
