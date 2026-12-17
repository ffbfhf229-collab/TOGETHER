import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { asSystem, type Tx } from "./db";
import { env } from "./env";
import { randomToken, sha256 } from "./crypto";
import type { Plan } from "@/lib/constants";
import { firebaseEnabled, sealFirebaseSession, openFirebaseSession } from './firebase';
import { firebaseCheckCookie } from './firebase-provider.mjs';

export const SESSION_COOKIE = "tg_session";
const SESSION_DAYS = 30;

export type SessionUser = {
  id: string;
  sessionId: string;
  email: string;
  role: "user" | "moderator" | "admin";
  status: "active" | "suspended" | "banned" | "deleted";
  suspendedUntil: string | null;
  plan: Plan;
  age: number;
  isMinor: boolean;
  needsGuardian: boolean;
  emailVerified: boolean;
  nickname: string;
  /** Profile name ("Alex Kim"); null when the member only set a nickname. */
  displayName: string | null;
  avatarId: string | null;
  onboarded: boolean;
  createdAt: string;
};

type Row = {
  session_id: string;
  last_seen_at: Date;
  id: string;
  email: string;
  role: SessionUser["role"];
  status: SessionUser["status"];
  suspended_until: Date | null;
  plan: Plan;
  age: number;
  is_minor: boolean;
  needs_guardian: boolean;
  email_verified: boolean;
  nickname: string;
  display_name: string | null;
  avatar_id: string | null;
  onboarding_completed_at: Date | null;
  created_at: Date;
  firebase_uid: string | null;
  firebase_session: string | null;
};

export async function createSession(tx: Tx, userId: string, userAgent: string | null, firebaseSession?: string): Promise<string> {
  const token = randomToken(32);
  await tx`
    insert into public.sessions (id, user_id, expires_at, user_agent, firebase_session)
    values (${sha256(token)}, ${userId}, now() + make_interval(days => ${firebaseSession ? 14 : SESSION_DAYS}), ${userAgent?.slice(0, 200) ?? null}, ${firebaseSession ? sealFirebaseSession(firebaseSession) : null})`;
  return token;
}

export function sessionCookieOptions(maxAgeSec = SESSION_DAYS * 86400) {
  return {
    httpOnly: true,
    secure: env.secureCookies,
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSec,
  };
}

export async function setSessionCookie(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions());
}

export async function clearSessionCookie() {
  (await cookies()).set(SESSION_COOKIE, "", { ...sessionCookieOptions(0), maxAge: 0 });
}

/** Looks up the session behind a raw cookie token. Expired/banned → null. */
export async function loadSession(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token || token.length < 20 || token.length > 100) return null;
  const id = sha256(token);
  return asSystem(async (tx) => {
    const [row] = await tx<Row[]>`
      select s.id as session_id, s.last_seen_at, s.firebase_session, u.firebase_uid, u.id, u.email, u.role, u.status, u.suspended_until, u.plan,
             m.age, m.is_minor, m.needs_guardian, m.email_verified, u.created_at,
             p.nickname, p.display_name, p.avatar_id, p.onboarding_completed_at
        from public.sessions s
        join public.users u on u.id = s.user_id
        join public.members m on m.id = u.id
        join public.profiles p on p.user_id = u.id
       where s.id = ${id} and s.expires_at > now() and u.deleted_at is null`;
    if (!row) return null;
    if (firebaseEnabled()) {
      // Check signed expiry, Firebase revocation and disabled/deleted users on
      // every request. Provider outages fail closed; they never fall back to a
      // local password or silently discard a valid device session.
      if (!row.firebase_uid || !row.firebase_session) return null;
      try {
        const { claims, identity } = await firebaseCheckCookie(openFirebaseSession(row.firebase_session));
        if (claims.uid !== row.firebase_uid) return null;
        if (identity.disabled || identity.email?.toLowerCase() !== row.email.toLowerCase()) return null;
        if (identity.emailVerified !== row.email_verified) {
          await tx`update public.users set email_verified_at = ${identity.emailVerified ? new Date() : null} where id = ${row.id}`;
          row.email_verified = identity.emailVerified;
        }
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (['SESSION_REVOKED','auth/session-cookie-expired','auth/session-cookie-revoked','auth/user-disabled','auth/user-not-found','auth/invalid-session-cookie'].includes(code || '')) {
          await tx`delete from public.sessions where id = ${id}`;
          return null;
        }
        // No provider error text: it can contain service account information.
        throw new Error('Authentication provider unavailable');
      }
    }
    if (row.status === "banned" || row.status === "deleted") {
      await tx`delete from public.sessions where user_id = ${row.id}`;
      return null;
    }
    if (row.status === "suspended" && row.suspended_until && row.suspended_until.getTime() < Date.now()) {
      await tx`update public.users set status = 'active', suspended_until = null, status_reason = null where id = ${row.id}`;
      row.status = "active";
      row.suspended_until = null;
    }
    if (Date.now() - row.last_seen_at.getTime() > 5 * 60_000) {
      await tx`update public.sessions set last_seen_at = now(), expires_at = case when firebase_session is null then now() + make_interval(days => ${SESSION_DAYS}) else expires_at end where id = ${id}`;
      await tx`update public.users set last_active_at = now() where id = ${row.id}`;
    }
    return {
      id: row.id,
      sessionId: row.session_id,
      email: row.email,
      role: row.role,
      status: row.status,
      suspendedUntil: row.suspended_until?.toISOString() ?? null,
      plan: row.plan,
      age: row.age,
      isMinor: row.is_minor,
      needsGuardian: row.needs_guardian,
      emailVerified: row.email_verified,
      nickname: row.nickname,
      displayName: row.display_name,
      avatarId: row.avatar_id,
      onboarded: row.onboarding_completed_at !== null,
      createdAt: row.created_at.toISOString(),
    };
  });
}

/** The signed-in member for server components (cached per request). */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return loadSession(token);
});

export const isStaff = (u: SessionUser | null) => !!u && (u.role === "admin" || u.role === "moderator");
export const isAdmin = (u: SessionUser | null) => !!u && u.role === "admin";
