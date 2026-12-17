import "server-only";
import type { NextResponse } from "next/server";
import { sql, tx, type Tx } from "../db";
import { config } from "../env";
import { hmac, randomToken, safeEqual, sha256 } from "../crypto";
import { authEvent } from "../audit";

/**
 * Owner sessions. The cookie holds a random 256-bit token; the database keeps
 * only its SHA-256 (owner_admin.sessions.id). The cookie has no Max-Age, so it
 * ends with the browser session, and every new browser session starts at the
 * password screen. On the server a session ends after 30 minutes without
 * activity or 8 hours in total (ADMIN_IDLE_MINUTES / ADMIN_SESSION_HOURS),
 * whichever comes first. A session that passed the password but not yet the
 * 2FA code ("mfa" stage) lasts 5 minutes and can only finish signing in.
 */
export const MFA_MINUTES = 5;

export const cookieName = () => (config().secureCookies ? "__Host-tga_session" : "tga_session");

export type Session = {
  id: string;
  stage: "mfa" | "active";
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  idleExpiresAt: string;
  ip: string | null;
};

type Row = {
  id: string;
  stage: "mfa" | "active";
  created_at: Date;
  last_seen_at: Date;
  expires_at: Date;
  ip: string | null;
  user_agent: string | null;
  revoked_at: Date | null;
  hard_expired: boolean;
  idle_expired: boolean;
};

function toSession(r: Pick<Row, "id" | "stage" | "created_at" | "last_seen_at" | "expires_at" | "ip">): Session {
  const idle = config().idleMinutes * 60_000;
  const idleAt = r.stage === "active" ? Math.min(r.last_seen_at.getTime() + idle, r.expires_at.getTime()) : r.expires_at.getTime();
  return {
    id: r.id,
    stage: r.stage,
    createdAt: r.created_at.toISOString(),
    lastSeenAt: r.last_seen_at.toISOString(),
    expiresAt: r.expires_at.toISOString(),
    idleExpiresAt: new Date(idleAt).toISOString(),
    ip: r.ip,
  };
}

export async function createSession(t: Tx, stage: "mfa" | "active", ip: string, userAgent: string) {
  const token = randomToken(32);
  const id = sha256(token);
  const minutes = stage === "mfa" ? MFA_MINUTES : config().absoluteHours * 60;
  const [row] = await t<Row[]>`
    insert into owner_admin.sessions (id, stage, expires_at, ip, user_agent)
    values (${id}, ${stage}, now() + make_interval(mins => ${minutes}), ${ip}, ${userAgent.slice(0, 300)})
    returning id, stage, created_at, last_seen_at, expires_at, ip`;
  return { token, session: toSession(row) };
}

/**
 * The session behind a cookie token, or null. Expired sessions are closed (and
 * logged) here. A session only works from the browser that created it: a
 * different User-Agent ends it, which makes a copied cookie much less useful.
 */
export async function loadSession(token: string | null | undefined, opts: { touch: boolean; userAgent: string; ip?: string }): Promise<Session | null> {
  if (!token || token.length < 40 || token.length > 64 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const id = sha256(token);
  const idle = config().idleMinutes;
  const [row] = await sql()<Row[]>`
    select id, stage, created_at, last_seen_at, expires_at, ip, user_agent, revoked_at,
           expires_at <= now() as hard_expired,
           (stage = 'active' and last_seen_at < now() - make_interval(mins => ${idle})) as idle_expired
    from owner_admin.sessions where id = ${id}`;
  if (!row || row.revoked_at) return null;
  const reason = row.hard_expired ? "expired" : row.idle_expired ? "idle_timeout" : (row.user_agent ?? "") !== opts.userAgent.slice(0, 300) ? "client_changed" : null;
  if (reason) {
    await tx(async (t) => {
      const closed = await t`update owner_admin.sessions set revoked_at = now(), revoked_reason = ${reason} where id = ${id} and revoked_at is null returning id`;
      if (closed.length) await authEvent(t, reason === "client_changed" ? "session_revoked" : "session_expired", { sessionId: id, ip: opts.ip, userAgent: opts.userAgent, detail: { reason, stage: row.stage } });
    });
    return null;
  }
  if (opts.touch && row.stage === "active") {
    const [t] = await sql()<{ last_seen_at: Date }[]>`
      update owner_admin.sessions set last_seen_at = now()
      where id = ${id} and last_seen_at < now() - interval '15 seconds' returning last_seen_at`;
    if (t) row.last_seen_at = t.last_seen_at;
  }
  return toSession(row);
}

export async function revokeSession(t: Tx, id: string, reason: string) {
  const r = await t`update owner_admin.sessions set revoked_at = now(), revoked_reason = ${reason} where id = ${id} and revoked_at is null returning id`;
  return r.length > 0;
}

export async function revokeAllSessions(t: Tx, reason: string, exceptId: string | null = null) {
  const r = await t`
    update owner_admin.sessions set revoked_at = now(), revoked_reason = ${reason}
    where revoked_at is null and expires_at > now() and (${exceptId}::text is null or id <> ${exceptId}) returning id`;
  return r.length;
}

/** CSRF token bound to the session: HMAC(ADMIN_SESSION_SECRET, session id). */
export const csrfToken = (sessionId: string) => hmac(config().sessionSecret(), `csrf:${sessionId}`);
export const csrfValid = (sessionId: string, token: string | null) => !!token && safeEqual(token, csrfToken(sessionId));

export function setSessionCookie(res: NextResponse, token: string) {
  // No maxAge/expires: a browser-session cookie. __Host- prefix on https (no Domain, Path=/, Secure).
  res.cookies.set(cookieName(), token, { httpOnly: true, secure: config().secureCookies, sameSite: "strict", path: "/" });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(cookieName(), "", { httpOnly: true, secure: config().secureCookies, sameSite: "strict", path: "/", maxAge: 0 });
}
