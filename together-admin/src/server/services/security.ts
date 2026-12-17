import "server-only";
import { z } from "zod";
import { dropTotal, sql, tx } from "../db";
import { audit, authEvent } from "../audit";
import { config } from "../env";
import { AdminError, notFound, zReason } from "../http";
import { revokeAllSessions, revokeSession } from "../auth/session";
import { LIMITS } from "../auth/throttle";

/** Security & Audit: sign-ins, sessions, the tamper-evident audit log. Read-only except for ending sessions. */

const LOGIN_KINDS = ["login_success", "login_password_ok", "login_failure", "login_blocked", "login_refused", "lockout", "mfa_success", "mfa_failure", "step_up_failure", "ip_denied"];

export const securityQuery = z.object({
  view: z.enum(["logins", "sessions", "audit", "events"]).default("audit"),
  q: z.string().trim().max(100).optional(),
  kind: z.string().trim().regex(/^[a-z_.]{0,60}$/).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

const PAGE = 50;

export async function securitySummary() {
  const s = sql();
  const [[counts], throttle, [chain], [owner]] = await Promise.all([
    s<{ failed24h: number; success24h: number; lockouts7d: number; active_sessions: number; admin_actions24h: number; config_changes7d: number; deploys7d: number }[]>`
      select
        (select count(*)::int from owner_admin.auth_events where kind in ('login_failure','mfa_failure','step_up_failure') and at > now() - interval '24 hours') as failed24h,
        (select count(*)::int from owner_admin.auth_events where kind = 'login_success' and at > now() - interval '24 hours') as success24h,
        (select count(*)::int from owner_admin.auth_events where kind = 'lockout' and at > now() - interval '7 days') as lockouts7d,
        (select count(*)::int from owner_admin.sessions where revoked_at is null and expires_at > now() and stage = 'active') as active_sessions,
        (select count(*)::int from owner_admin.audit_log where at > now() - interval '24 hours') as admin_actions24h,
        (select count(*)::int from owner_admin.audit_log where (action like 'platform.%' or action like 'settings.%') and at > now() - interval '7 days') as config_changes7d,
        (select count(*)::int from owner_admin.audit_log where (action like 'deploy.%' or action like 'rollback.%') and at > now() - interval '7 days') as deploys7d`,
    s<{ scope: string; ip: string | null; failures: number; locked_until: Date | null; lockouts: number; window_start: Date }[]>`
      select case when key = 'global' then 'global' else 'ip' end as scope, case when key = 'global' then null else substr(key, 4) end as ip, failures, locked_until, lockouts, window_start
      from owner_admin.login_throttle where (locked_until > now()) or (failures > 0 and window_start > now() - make_interval(mins => ${LIMITS.windowMin}))
      order by updated_at desc limit 20`,
    s<{ checked: number; first_broken: string | null }[]>`select checked::int, first_broken::text from owner_admin.verify_audit_chain()`,
    s<{ totp_enabled_at: Date | null; password_changed_at: Date | null }[]>`select totp_enabled_at, password_changed_at from owner_admin.owner where id = 1`,
  ]);
  const c = config();
  return {
    counts,
    throttle: throttle.map((t) => ({ ...t, locked: !!t.locked_until && t.locked_until > new Date() })),
    limits: LIMITS,
    chain: { checked: chain.checked, intact: chain.first_broken === null, firstBroken: chain.first_broken },
    posture: {
      twoFactor: !!owner?.totp_enabled_at,
      temporaryPassword: !owner?.password_changed_at,
      httpsOnly: c.secureCookies,
      ipAllowList: c.allowedIps.length > 0,
      productionRules: c.production,
      idleMinutes: c.idleMinutes,
      sessionHours: c.absoluteHours,
    },
  };
}

export async function securityList(q: z.infer<typeof securityQuery>, currentSessionId: string) {
  const s = sql();
  const offset = (q.page - 1) * PAGE;
  if (q.view === "sessions") {
    const rows = await s<{ id: string; stage: string; created_at: Date; last_seen_at: Date; expires_at: Date; ip: string | null; user_agent: string | null; revoked_at: Date | null; revoked_reason: string | null; total: number }[]>`
      select id, stage, created_at, last_seen_at, expires_at, ip, user_agent, revoked_at, revoked_reason, count(*) over()::int as total
      from owner_admin.sessions order by created_at desc limit ${PAGE} offset ${offset}`;
    return {
      view: q.view,
      total: rows[0]?.total ?? 0,
      pageSize: PAGE,
      items: dropTotal(rows).map((r) => ({
        ...r,
        ref: r.id.slice(0, 12),
        current: r.id === currentSessionId,
        state: r.revoked_at ? "ended" : r.expires_at < new Date() ? "expired" : "active",
      })),
    };
  }
  if (q.view === "logins" || q.view === "events") {
    const kinds = q.view === "logins" ? LOGIN_KINDS : null;
    const rows = await s<{ id: string; at: Date; kind: string; ip: string | null; user_agent: string | null; session_id: string | null; detail: Record<string, unknown>; total: number }[]>`
      select id::text, at, kind, ip, user_agent, session_id, detail, count(*) over()::int as total from owner_admin.auth_events
      where (${kinds}::text[] is null or kind = any(${kinds}::text[]))
        and (${q.kind ?? null}::text is null or kind = ${q.kind ?? null})
        and (${q.q ?? null}::text is null or ip ilike ${"%" + escapeLike(q.q ?? "") + "%"} or user_agent ilike ${"%" + escapeLike(q.q ?? "") + "%"})
      order by at desc, id desc limit ${PAGE} offset ${offset}`;
    return { view: q.view, total: rows[0]?.total ?? 0, pageSize: PAGE, items: dropTotal(rows) };
  }
  const rows = await s<{ id: string; seq: string; at: Date; admin_id: string | null; action: string; target_type: string | null; target_id: string | null; reason: string | null; metadata: Record<string, unknown>; ip: string | null; hash: string; total: number }[]>`
    select id::text, seq::text, at, admin_id, action, target_type, target_id, reason, metadata, ip, hash, count(*) over()::int as total
    from owner_admin.audit_log
    where (${q.kind ?? null}::text is null or action like ${(q.kind ?? "") + "%"})
      and (${q.q ?? null}::text is null or action ilike ${"%" + escapeLike(q.q ?? "") + "%"} or target_id ilike ${"%" + escapeLike(q.q ?? "") + "%"} or reason ilike ${"%" + escapeLike(q.q ?? "") + "%"})
    order by seq desc limit ${PAGE} offset ${offset}`;
  return { view: q.view, total: rows[0]?.total ?? 0, pageSize: PAGE, items: dropTotal(rows).map(({ hash, ...r }) => ({ ...r, hash: hash.slice(0, 16) })) };
}

const escapeLike = (v: string) => v.replace(/[\\%_]/g, (m) => "\\" + m);

export const sessionAction = z
  .object({
    scope: z.enum(["one", "others"]),
    id: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    reason: zReason,
  })
  .strict()
  .refine((b) => b.scope === "others" || !!b.id, { message: "Choose a session.", path: ["id"] });

export async function endSessions(body: z.infer<typeof sessionAction>, current: { id: string }, actor: { adminId: string; ip: string; ua: string }) {
  return tx(async (t) => {
    let ended = 0;
    if (body.scope === "one") {
      if (body.id === current.id) throw new AdminError(400, "current_session", "Use Sign out to end this session.");
      const [row] = await t<{ revoked_at: Date | null }[]>`select revoked_at from owner_admin.sessions where id = ${body.id!}`;
      if (!row) throw notFound("This session does not exist.");
      if (!row.revoked_at) {
        await revokeSession(t, body.id!, "ended_by_owner");
        ended = 1;
      }
    } else {
      ended = (await revokeAllSessions(t, "ended_by_owner", current.id)) ?? 0;
    }
    await authEvent(t, "session_revoked", { ip: actor.ip, userAgent: actor.ua, sessionId: current.id, detail: { scope: body.scope, ended } });
    await audit(t, { adminId: actor.adminId, action: "security.sessions_end", targetType: "session", targetId: body.scope === "one" ? body.id!.slice(0, 12) : "others", reason: body.reason, metadata: { ended }, ip: actor.ip });
    return { ended };
  });
}
