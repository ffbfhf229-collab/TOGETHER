import "server-only";
import { z } from "zod";
import { json, sql, tx, type Tx } from "../db";
import { audit } from "../audit";
import { AdminError, notFound, zReason } from "../http";

/**
 * Account moderation from TOGETHER ADMIN. It changes the same columns the
 * in-app staff tools use (users.status, suspended_until, status_reason), tells
 * the member through the usual account_status notification, and writes three
 * records: the owner's append-only moderation history
 * (owner_admin.moderation_actions), the hash-chained owner audit log, and the
 * app's own audit_log (actor "TOGETHER ADMIN"). Nothing is ever deleted.
 */
/** The categories the member's Safety page has labels for. */
export const WARNING_CATEGORIES = ["community_guidelines", "harassment", "threat", "spam", "scam", "phishing", "impersonation", "contact_sharing", "self_harm_incitement", "grooming"] as const;

export const actionBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("warn"), reason: zReason, message: z.string().trim().min(3).max(600), category: z.enum(WARNING_CATEGORIES).default("community_guidelines") }),
  z.object({ action: z.literal("suspend"), reason: zReason, days: z.number().int().min(1).max(365) }),
  z.object({ action: z.literal("ban"), reason: zReason }),
  z.object({ action: z.literal("unban"), reason: zReason }),
  z.object({ action: z.literal("note"), reason: z.string().trim().min(3, "Write a note (at least 3 characters).").max(1000) }),
]);
export type ActionBody = z.infer<typeof actionBody>;

type Target = { id: string; status: string; username: string | null; suspended_until: Date | null };

async function lockTarget(t: Tx, userId: string): Promise<Target> {
  const [u] = await t<Target[]>`
    select u.id, u.status, p.nickname as username, u.suspended_until
    from public.users u left join public.profiles p on p.user_id = u.id where u.id = ${userId} for update of u`;
  if (!u) throw notFound("Member not found.");
  return u;
}

async function appAudit(t: Tx, action: string, userId: string, details: Record<string, unknown>) {
  await t`insert into public.audit_log (actor_id, action, target_type, target_id, details)
          values (null, ${action}, 'user', ${userId}, ${json({ ...details, via: "together_admin" })})`;
}

async function notifyStatus(t: Tx, userId: string, data: Record<string, unknown>) {
  await t`insert into public.notifications (user_id, type, data) values (${userId}, 'account_status', ${json(data)})`;
}

export async function moderateUser(userId: string, body: ActionBody, who: { adminId: string; ip: string }) {
  return tx(async (t) => {
    const u = await lockTarget(t, userId);
    if (u.status === "deleted" && body.action !== "note") throw new AdminError(409, "conflict", "This account was deleted by the member.");
    let expiresAt: Date | null = null;
    const metadata: Record<string, unknown> = { previousStatus: u.status };
    switch (body.action) {
      case "warn": {
        const [w] = await t<{ id: string }[]>`
          insert into public.safety_actions (user_id, kind, scope, category, explanation, source)
          values (${userId}, 'warning', 'account', ${body.category}, ${body.message}, 'moderator') returning id`;
        metadata.safetyActionId = w.id;
        metadata.message = body.message;
        metadata.category = body.category;
        break;
      }
      case "suspend": {
        if (u.status === "banned") throw new AdminError(409, "conflict", "This member is banned. Unban first if you want a temporary suspension instead.");
        const [r] = await t<{ until: Date }[]>`
          update public.users set status = 'suspended', suspended_until = now() + make_interval(days => ${body.days}), status_reason = ${body.reason}
          where id = ${userId} returning suspended_until as until`;
        expiresAt = r.until;
        metadata.days = body.days;
        await notifyStatus(t, userId, { status: "suspended", days: body.days, reason: body.reason });
        break;
      }
      case "ban": {
        if (u.status === "banned") throw new AdminError(409, "conflict", "This member is already banned.");
        await t`update public.users set status = 'banned', suspended_until = null, status_reason = ${body.reason} where id = ${userId}`;
        const ended = await t`delete from public.sessions where user_id = ${userId} returning id`;
        metadata.sessionsEnded = ended.length;
        break;
      }
      case "unban": {
        if (u.status !== "banned" && u.status !== "suspended") throw new AdminError(409, "conflict", "This member is not banned or suspended.");
        await t`update public.users set status = 'active', suspended_until = null, status_reason = null where id = ${userId}`;
        await notifyStatus(t, userId, { status: "active" });
        break;
      }
      case "note":
        break;
    }
    const kind = { warn: "warning", suspend: "suspension", ban: "ban", unban: "unban", note: "note" }[body.action];
    const [m] = await t<{ id: string; created_at: Date }[]>`
      insert into owner_admin.moderation_actions (user_id, username, kind, reason, expires_at, metadata, admin_id)
      values (${userId}, ${u.username}, ${kind}, ${body.reason}, ${expiresAt}, ${json(metadata)}, ${who.adminId})
      returning id, created_at`;
    if (body.action !== "note") await appAudit(t, `user.${body.action}`, userId, { reason: body.reason, ...metadata });
    await audit(t, { adminId: who.adminId, action: `user.${body.action}`, targetType: "user", targetId: userId, reason: body.reason, metadata: { ...metadata, moderationId: m.id }, ip: who.ip });
    const [after] = await t<{ status: string; suspended_until: Date | null }[]>`select status, suspended_until from public.users where id = ${userId}`;
    return { moderationId: m.id, status: after.status, suspendedUntil: after.suspended_until };
  });
}

export const moderationQuery = z.object({
  view: z.enum(["bans", "history", "appeals", "reports"]).default("bans"),
  reportStatus: z.enum(["open", "reviewing", "resolved", "dismissed", "all"]).default("open"),
  q: z.string().trim().max(200).default(""),
  type: z.enum(["all", "temporary", "permanent"]).default("all"),
  kind: z.enum(["all", "warning", "suspension", "ban", "unban", "note", "appeal_upheld", "appeal_overturned"]).default("all"),
  appealStatus: z.enum(["open", "upheld", "overturned", "withdrawn", "all"]).default("open"),
});

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function moderationOverview(q: z.infer<typeof moderationQuery>) {
  const s = sql();
  const like = `%${likeEscape(q.q)}%`;
  const [counts] = await s<{ banned: number; suspended: number; expiring_week: number; open_appeals: number; actions_30d: number }[]>`
    select (select count(*)::int from public.users where status = 'banned') as banned,
           (select count(*)::int from public.users where status = 'suspended' and (suspended_until is null or suspended_until > now())) as suspended,
           (select count(*)::int from public.users where status = 'suspended' and suspended_until between now() and now() + interval '7 days') as expiring_week,
           (select count(*)::int from public.appeals where status = 'open') as open_appeals,
           (select count(*)::int from owner_admin.moderation_actions where created_at > now() - interval '30 days') as actions_30d`;
  if (q.view === "reports") {
    const reports = await s<{ id: string; target_type: string; target_id: string; target_user_id: string | null; username: string | null; reason: string; details: string; status: string; resolution: string | null; preview: string | null; priority: number; created_at: Date }[]>`
      select r.id, r.target_type, r.target_id, r.target_user_id, p.nickname as username, r.reason, r.details, r.status, r.resolution, r.priority, r.created_at,
        case r.target_type
          when 'post' then (select left(body, 1200) from public.posts where id = r.target_id)
          when 'comment' then (select left(body, 1200) from public.comments where id = r.target_id)
          when 'message' then (select left(body, 1200) from public.messages where id = r.target_id)
          when 'user' then (select left(bio, 1200) from public.profiles where user_id = r.target_id)
          else null end as preview
      from public.reports r left join public.profiles p on p.user_id = r.target_user_id
      where (${q.reportStatus} = 'all' or r.status = ${q.reportStatus})
        and (${q.q} = '' or r.reason ilike ${like} or r.details ilike ${like} or p.nickname ilike ${like} or r.id::text = ${q.q})
      order by r.priority asc, r.created_at asc limit 201`;
    return { counts, reports: reports.slice(0, 200), truncated: reports.length > 200 };
  }
  if (q.view === "bans") {
    const rows = await s`
      select u.id, p.nickname as username, u.email, u.status, u.status_reason, u.suspended_until,
             (select max(created_at) from owner_admin.moderation_actions m where m.user_id = u.id and m.kind in ('ban', 'suspension')) as since,
             (select count(*)::int from public.appeals a where a.user_id = u.id and a.status = 'open') as open_appeals
      from public.users u left join public.profiles p on p.user_id = u.id
      where (u.status = 'banned' or (u.status = 'suspended' and (u.suspended_until is null or u.suspended_until > now())))
        and (${q.type} = 'all' or (${q.type} = 'permanent' and u.status = 'banned') or (${q.type} = 'temporary' and u.status = 'suspended'))
        and (${q.q} = '' or u.email ilike ${like} or p.nickname ilike ${like} or u.id::text = ${q.q.toLowerCase()})
      order by coalesce(u.suspended_until, 'infinity'::timestamptz) asc, u.updated_at desc
      limit 200`;
    return { counts, bans: rows };
  }
  if (q.view === "history") {
    const rows = await s`
      select m.id, m.user_id, m.username, m.kind, m.reason, m.expires_at, m.metadata, m.created_at
      from owner_admin.moderation_actions m
      where (${q.kind} = 'all' or m.kind = ${q.kind})
        and (${q.q} = '' or m.username ilike ${like} or m.user_id::text = ${q.q.toLowerCase()} or m.reason ilike ${like})
      order by m.created_at desc limit 200`;
    return { counts, history: rows };
  }
  const rows = await s`
    select a.id, a.user_id, p.nickname as username, a.target_type, a.target_id, a.status, a.message, a.quoted_text, a.resolution,
           a.created_at, a.handled_at, u.status as user_status, u.status_reason
    from public.appeals a join public.users u on u.id = a.user_id left join public.profiles p on p.user_id = a.user_id
    where (${q.appealStatus} = 'all' or a.status = ${q.appealStatus})
      and (${q.q} = '' or p.nickname ilike ${like} or a.user_id::text = ${q.q.toLowerCase()} or a.message ilike ${like})
    order by (a.status = 'open') desc, a.created_at desc limit 200`;
  return { counts, appeals: rows };
}

export const reportBody = z.object({ action: z.enum(["review", "resolve", "dismiss"]), reason: zReason });
/** Review the same member reports as the staff app, with independent owner authorization. */
export async function decideReport(id: string, body: z.infer<typeof reportBody>, who: { adminId: string; ip: string }) {
  return tx(async t => {
    const [report] = await t<{ id: string; target_type: string; target_id: string; status: string }[]>`select id, target_type, target_id, status from public.reports where id = ${id} for update`;
    if (!report) throw notFound("Report not found.");
    if (!["open", "reviewing"].includes(report.status)) throw new AdminError(409, "conflict", "This report has already been closed. Refresh the queue.");
    const status = body.action === "review" ? "reviewing" : body.action === "dismiss" ? "dismissed" : "resolved";
    const affected = await t<{ id: string; reporter_id: string | null }[]>`
      update public.reports set status = ${status}, resolution = ${body.reason}, handled_by = null, handled_at = now()
      where status in ('open', 'reviewing') and ${body.action === "review" ? t`id = ${id}` : t`target_type = ${report.target_type} and target_id = ${report.target_id}`}
      returning id, reporter_id`;
    if (body.action !== "review") {
      for (const r of affected) if (r.reporter_id) await t`insert into public.notifications (user_id, type, entity_type, entity_id, data) values (${r.reporter_id}, 'report_update', 'report', ${r.id}, ${json({ outcome: status === "dismissed" ? "no_action" : "action_taken" })})`;
    }
    await audit(t, { adminId: who.adminId, action: `report.${body.action}`, targetType: "report", targetId: id, reason: body.reason, metadata: { targetType: report.target_type, targetId: report.target_id, affected: affected.length }, ip: who.ip });
    await t`insert into public.audit_log (actor_id, action, target_type, target_id, details) values (null, ${`admin.report.${body.action}`}, 'report', ${id}, ${json({ via: "together_admin", note: body.reason })})`;
    return { ok: true, affected: affected.length };
  });
}

export const appealBody = z.object({
  decision: z.enum(["upheld", "overturned"]),
  resolution: z.string().trim().min(3, "Explain the decision to the member.").max(1000),
});

/** Same effects as the in-app appeal review; the decision is recorded, never deleted. */
export async function decideAppeal(id: string, body: z.infer<typeof appealBody>, who: { adminId: string; ip: string }) {
  return tx(async (t) => {
    const [a] = await t<{ id: string; user_id: string; target_type: string; target_id: string | null }[]>`
      update public.appeals set status = ${body.decision}, resolution = ${body.resolution}, reviewer_id = null, handled_at = now()
      where id = ${id} and status = 'open' returning id, user_id, target_type, target_id`;
    if (!a) throw notFound("Open appeal not found. It may have been decided already.");
    if (a.target_type === "contact_filter") {
      await t`update public.contact_filter_events set outcome = ${body.decision === "overturned" ? "false_positive" : "confirmed"} where id = ${a.target_id}`;
    }
    if (body.decision === "overturned") {
      if (a.target_type === "safety_action") {
        await t`update public.safety_actions set status = 'overturned' where id = ${a.target_id} and user_id = ${a.user_id}`;
      } else if (a.target_type === "account") {
        await t`update public.users set status = 'active', suspended_until = null, status_reason = null where id = ${a.user_id} and status in ('suspended', 'banned')`;
      } else if (a.target_type === "content") {
        await t`update public.posts set status = 'active' where id = ${a.target_id} and author_id = ${a.user_id} and status = 'removed'`;
        await t`update public.comments set status = 'visible' where id = ${a.target_id} and author_id = ${a.user_id} and status = 'removed'`;
      }
    }
    const [u] = await t<{ username: string | null }[]>`select nickname as username from public.profiles where user_id = ${a.user_id}`;
    await t`
      insert into owner_admin.moderation_actions (user_id, username, kind, reason, metadata, admin_id)
      values (${a.user_id}, ${u?.username ?? null}, ${body.decision === "upheld" ? "appeal_upheld" : "appeal_overturned"}, ${body.resolution},
              ${json({ appealId: a.id, targetType: a.target_type, targetId: a.target_id })}, ${who.adminId})`;
    await appAudit(t, `appeal.${body.decision}`, a.user_id, { appealId: a.id, targetType: a.target_type, targetId: a.target_id });
    await audit(t, { adminId: who.adminId, action: `appeal.${body.decision}`, targetType: "appeal", targetId: a.id, reason: body.resolution, metadata: { userId: a.user_id, targetType: a.target_type }, ip: who.ip });
    return { appeal: { id: a.id, status: body.decision } };
  });
}
