import "server-only";
import { json, type Tx } from "./db";

/**
 * The owner audit log (owner_admin.audit_log) is append-only and hash-chained in
 * the database: UPDATE, DELETE and TRUNCATE raise an error, and every row stores
 * the SHA-256 of its content plus the previous row's hash, so a gap or an edit
 * made with direct database access shows up in verify_audit_chain().
 * Credentials never reach it: sensitive keys are replaced before writing.
 */
const SENSITIVE = /(pass(word|wd)?|secret|token|api[_-]?key|authorization|cookie|totp|otp|csrf|session)/i;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[…]";
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 50)) {
      out[k] = SENSITIVE.test(k) || k === "code" || k === "hash" ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") return value.length > 2000 ? `${value.slice(0, 2000)}…` : value;
  return value ?? null;
}

export type AuditEntry = {
  adminId: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
};

export async function audit(t: Tx, a: AuditEntry) {
  await t`
    insert into owner_admin.audit_log (admin_id, action, target_type, target_id, reason, metadata, ip)
    values (${a.adminId}, ${a.action}, ${a.targetType ?? null}, ${a.targetId ?? null}, ${a.reason ?? null},
            ${json(redact(a.metadata ?? {}))}, ${a.ip ?? null})`;
}

export type AuthEventKind =
  | "login_success"
  | "login_password_ok"
  | "login_failure"
  | "login_blocked"
  | "login_refused"
  | "lockout"
  | "mfa_success"
  | "mfa_failure"
  | "logout"
  | "session_expired"
  | "session_revoked"
  | "password_changed"
  | "totp_enabled"
  | "totp_disabled"
  | "step_up_failure"
  | "ip_denied";

export async function authEvent(t: Tx, kind: AuthEventKind, e: { ip?: string | null; userAgent?: string | null; sessionId?: string | null; detail?: Record<string, unknown> } = {}) {
  await t`
    insert into owner_admin.auth_events (kind, ip, user_agent, session_id, detail)
    values (${kind}, ${e.ip ?? null}, ${e.userAgent?.slice(0, 300) ?? null}, ${e.sessionId ? e.sessionId.slice(0, 12) : null},
            ${json(redact(e.detail ?? {}))})`;
}
