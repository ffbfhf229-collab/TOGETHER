import type { Auth, DecodedIdToken, UserRecord } from 'firebase-admin/auth';
export function firebaseEnabled(): boolean;
export class FirebaseError extends Error { code: string; status: number; constructor(code: string, status?: number); }
export function firebaseAuth(): Auth;
export function firebaseSignup(email: string, password: string): Promise<{ localId: string; idToken: string }>;
export function firebaseLogin(email: string, password: string): Promise<{ uid: string; idToken: string; emailVerified: boolean }>;
export function firebaseCookie(idToken: string): Promise<string>;
export function firebaseCheckCookie(cookie: string): Promise<{ claims: DecodedIdToken; identity: UserRecord }>;
export function firebaseSendVerification(uid: string, idToken?: string): Promise<void>;
export function firebaseSendReset(email: string): Promise<void>;
export function firebaseApplyVerification(oobCode: string): Promise<{ localId: string; email: string }>;
export function firebaseResetPassword(oobCode: string, newPassword: string): Promise<{ email: string }>;
