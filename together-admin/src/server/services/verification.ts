import "server-only";
import { z } from "zod";
import { json, sql, tx, type Tx } from "../db";
import { audit } from "../audit";
import { AdminError, notFound, zReason } from "../http";

/**
 * Owner review of identity verification for offline activities.
 *
 * An external provider checks identity and age; TOGETHER only ever receives the
 * result, the age band and the provider's reference. The owner then approves a
 * member for offline activities, rejects them, asks for a new attempt, or
 * revokes an earlier approval. Nothing here reads or shows document images,
 * document numbers or biometric data, because TOGETHER never stores any.
 *
 * Every decision writes three records: the member-visible verification_events
 * history, the app's audit_log and the hash-chained owner audit log.
 */
export const verificationQuery = z.object({
  view: z.enum(["pending", "approved", "rejected", "all"]).default("pending"),
  q: z.string().trim().max(80).optional().default(""),
});

export const decisionBody = z.object({
  decision: z.enum(["approve", "reject", "retry", "revoke"]),
  reason: zReason.max(500),
});

type Row = {
  user_id: string;
  nickname: string | null;
  display_name: string | null;
  status: string;
  review_status: string;
  age_band: string | null;
  provider: string;
  verified_at: Date | null;
  expires_at: Date | null;
  submitted_at: Date | null;
  reviewed_at: Date | null;
  review_reason: string | null;
  failure_reason: string | null;
  account_status: string;
  is_minor: boolean;
  guardian_offline: boolean;
};

export async function verificationOverview(q: z.infer<typeof verificationQuery>) {
  const term = q.q ? `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const rows = await sql()<Row[]>`
    select v.user_id, p.nickname, p.display_name, v.status, v.review_status, v.age_band, v.provider,
           v.verified_at, v.expires_at, v.submitted_at, v.reviewed_at, v.review_reason, v.failure_reason,
           u.status as account_status, coalesce(u.birth_date > current_date - interval '18 years', false) as is_minor,
           u.guardian_offline_consent_at is not null as guardian_offline
      from public.participant_verifications v
      join public.users u on u.id = v.user_id
      left join public.profiles p on p.user_id = v.user_id
     where (${q.view} = 'all'
            or (${q.view} = 'pending' and v.status = 'verified' and v.review_status = 'pending')
            or (${q.view} = 'approved' and v.review_status = 'approved')
            or (${q.view} = 'rejected' and (v.review_status in ('rejected', 'revoked', 'retry_requested') or v.status = 'rejected')))
       and (${term}::text is null or p.nickname ilike ${term} or p.display_name ilike ${term} or v.user_id::text = ${q.q})
     order by case when v.review_status = 'pending' then 0 else 1 end, coalesce(v.submitted_at, v.updated_at) asc
     limit 200`;
  const [counts] = await sql()<{ pending: number; approved: number; rejected: number; revoked: number }[]>`
    select count(*) filter (where status = 'verified' and review_status = 'pending')::int as pending,
           count(*) filter (where review_status = 'approved' and (expires_at is null or expires_at > now()))::int as approved,
           count(*) filter (where review_status = 'rejected' or status = 'rejected')::int as rejected,
           count(*) filter (where review_status = 'revoked')::int as revoked
      from public.participant_verifications`;
  return {
    counts,
    items: rows.map((r) => ({
      userId: r.user_id,
      // A short account reference, enough to find the member, not a document number.
      accountRef: r.user_id.slice(0, 8),
      nickname: r.nickname,
      displayName: r.display_name,
      providerStatus: r.status,
      reviewStatus: r.review_status,
      ageBand: r.age_band,
      provider: r.provider,
      isMinor: r.is_minor,
      guardianOffline: r.guardian_offline,
      accountStatus: r.account_status,
      verifiedAt: r.verified_at,
      expiresAt: r.expires_at,
      submittedAt: r.submitted_at,
      reviewedAt: r.reviewed_at,
      reviewReason: r.review_reason,
      failureReason: r.failure_reason,
    })),
  };
}

export async function verificationHistory(userId: string) {
  const events = await sql()<{ id: string; action: string; reason: string | null; by_member: boolean; created_at: Date }[]>`
    select id, action, reason, actor_id is not null as by_member, created_at
      from public.verification_events where user_id = ${userId} order by created_at desc limit 50`;
  return { events };
}

const NEXT: Record<z.infer<typeof decisionBody>["decision"], { review: string; event: string; notice: string }> = {
  approve: { review: "approved", event: "approved", notice: "verification_approved" },
  reject: { review: "rejected", event: "rejected", notice: "verification_rejected" },
  retry: { review: "retry_requested", event: "retry_requested", notice: "verification_retry" },
  revoke: { review: "revoked", event: "revoked", notice: "verification_revoked" },
};

async function lock(t: Tx, userId: string) {
  const [v] = await t<{ status: string; review_status: string; expires_at: Date | null; account_status: string }[]>`
    select v.status, v.review_status, v.expires_at, u.status as account_status
      from public.participant_verifications v join public.users u on u.id = v.user_id
     where v.user_id = ${userId} for update of v`;
  if (!v) throw notFound("This member has no verification.");
  return v;
}

export async function decideVerification(userId: string, body: z.infer<typeof decisionBody>, who: { adminId: string; ip: string }) {
  return tx(async (t) => {
    const v = await lock(t, userId);
    const d = body.decision;
    if (d === "approve") {
      // Only a provider result the owner has not decided yet can be approved: never a missing or failed check.
      if (v.status !== "verified") throw new AdminError(409, "conflict", "Only a check the provider verified can be approved.");
      if (v.expires_at && v.expires_at.getTime() < Date.now()) throw new AdminError(409, "conflict", "This verification has expired. Ask the member to verify again.");
      if (v.review_status !== "pending") throw new AdminError(409, "conflict", "This verification isn't waiting for review.");
      if (v.account_status !== "active") throw new AdminError(409, "conflict", "The account isn't active.");
    } else if (d === "reject" || d === "retry") {
      if (v.review_status !== "pending") throw new AdminError(409, "conflict", "This verification isn't waiting for review.");
    } else if (d === "revoke") {
      if (v.review_status !== "approved") throw new AdminError(409, "conflict", "Only an approved member can be revoked.");
    }
    const next = NEXT[d];
    await t`
      update public.participant_verifications
         set review_status = ${next.review}, review_reason = ${body.reason}, reviewed_at = now(), reviewed_by = null, updated_at = now()
       where user_id = ${userId}`;
    await t`insert into public.verification_events (user_id, actor_id, action, reason) values (${userId}, null, ${next.event}, ${body.reason})`;
    await t`insert into public.notifications (user_id, type, data)
            values (${userId}, 'account_status', ${json({ kind: next.notice, reason: body.reason })})`;
    await t`insert into public.audit_log (actor_id, action, target_type, target_id, details)
            values (null, ${`verification.${next.event}`}, 'user', ${userId}, ${json({ reason: body.reason, via: "together_admin" })})`;
    await audit(t, {
      adminId: who.adminId,
      action: `verification.${d}`,
      targetType: "user",
      targetId: userId,
      reason: body.reason,
      metadata: { previousReview: v.review_status, providerStatus: v.status },
      ip: who.ip,
    });
    return { ok: true, reviewStatus: next.review };
  });
}
