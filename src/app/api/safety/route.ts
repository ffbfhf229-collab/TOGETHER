import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { activeRestriction } from "@/server/trust";
import { verificationState } from "@/server/verification";

/**
 * The member's own Trust & Safety record: protective actions on the account,
 * contact-filter decisions, appeals, reports they filed and verification.
 * Works for suspended accounts too (they can read and appeal).
 */
export const GET = handler({ auth: "user" }, async ({ user, db }) => {
  const own = await db(async (tx) => {
    const actions = await tx<{ id: string; kind: string; scope: string; category: string; explanation: string; source: string; starts_at: Date; ends_at: Date | null; status: string; created_at: Date }[]>`
      select id, kind, scope, category, explanation, source, starts_at, ends_at, status, created_at
        from public.safety_actions where user_id = ${user.id} and created_at > now() - interval '180 days'
       order by created_at desc limit 50`;
    const decisions = await tx<{ id: string; action: string; confidence: number; signals: string[]; explanation: string; disputed_at: Date | null; outcome: string | null; created_at: Date }[]>`
      select id, action, confidence, signals, explanation, disputed_at, outcome, created_at
        from public.contact_filter_events where user_id = ${user.id} and created_at > now() - interval '30 days'
       order by created_at desc limit 30`;
    const appeals = await tx<{ id: string; target_type: string; target_id: string | null; message: string; status: string; resolution: string | null; created_at: Date; handled_at: Date | null }[]>`
      select id, target_type, target_id, message, status, resolution, created_at, handled_at
        from public.appeals where user_id = ${user.id} order by created_at desc limit 30`;
    const reports = await tx<{ id: string; target_type: string; reason: string; status: string; created_at: Date; handled_at: Date | null }[]>`
      select id, target_type, reason, status, created_at, handled_at
        from public.reports where reporter_id = ${user.id} and created_at > now() - interval '180 days'
       order by created_at desc limit 30`;
    const restriction = await activeRestriction(tx, user.id);
    const verification = await verificationState(tx, user.id);
    return { actions, decisions, appeals, reports, restriction, verification };
  });
  // Blocked members: read with the system role so the profile join works for every block.
  const blocked = await asSystem((tx) => tx<{ n: number }[]>`select count(*)::int as n from public.blocks where blocker_id = ${user.id}`);
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return {
    account: { status: user.status, suspendedUntil: user.suspendedUntil, emailVerified: user.emailVerified, isMinor: user.isMinor },
    restriction: own.restriction ? { scope: own.restriction.scope, endsAt: iso(own.restriction.ends_at) } : null,
    verification: own.verification,
    blockedCount: blocked[0]?.n ?? 0,
    actions: own.actions.map((a) => ({ id: a.id, kind: a.kind, scope: a.scope, category: a.category, explanation: a.explanation, source: a.source, startsAt: iso(a.starts_at), endsAt: iso(a.ends_at), status: a.status, createdAt: iso(a.created_at) })),
    decisions: own.decisions.map((d) => ({ id: d.id, action: d.action, confidence: d.confidence, signals: d.signals, explanation: d.explanation, disputedAt: iso(d.disputed_at), outcome: d.outcome, createdAt: iso(d.created_at) })),
    appeals: own.appeals.map((a) => ({ id: a.id, targetType: a.target_type, targetId: a.target_id, message: a.message, status: a.status, resolution: a.resolution, createdAt: iso(a.created_at), handledAt: iso(a.handled_at) })),
    reports: own.reports.map((r) => ({ id: r.id, targetType: r.target_type, reason: r.reason, status: r.status, createdAt: iso(r.created_at), handledAt: iso(r.handled_at) })),
  };
});
