import "server-only";
import { asSystem, type Tx } from "./db";
import { ApiError, forbidden } from "./errors";
import type { SessionUser } from "./auth";
import { audit } from "./notify";
import { detectContactInfo, assessRisk, type RiskCategory } from "@/lib/safety-detect";

/**
 * Trust & Safety enforcement for chat messages.
 *
 *   • Contact-information filter in restricted chats (new-contact "intro" chats,
 *     direct chats without a friendship, and any chat with a member under 18):
 *     high confidence → stopped, medium → stopped only when a minor is involved,
 *     otherwise allowed with a notice. The sender always gets the reason and can
 *     ask for a human review of the decision.
 *   • Risk patterns (threats, phishing, scams, impersonation, grooming) in every
 *     chat: high confidence → stopped and sent to human review; medium → sent to
 *     human review without stopping the message.
 *   • Progressive enforcement: warning → 24 h restriction → human review. An
 *     automatic decision never suspends or bans an account; only staff can.
 */

const RESTRICTION_HOURS = 24;

type BlockRecord =
  | { type: "contact"; userId: string; conversationId: string; confidence: number; signals: string[]; explanation: string; bypass: boolean }
  | { type: "risk"; userId: string; conversationId: string; confidence: number; category: RiskCategory; explanation: string };

/** Thrown inside a message transaction; persisted afterwards by `withSafetyRecords` (the transaction rolls back). */
export class SafetyBlock extends ApiError {
  constructor(message: string, public record: BlockRecord) {
    super(422, record.type === "contact" ? "contact_info" : "unsafe_content", message);
  }
}

export type ScreenResult = { notice: string | null; review: { category: RiskCategory; explanation: string } | null };

/** Active restriction on this member's messaging, if any. */
export async function activeRestriction(tx: Tx, userId: string) {
  const [r] = await tx<{ scope: "messaging" | "restricted_chats" | "posting" | "account"; ends_at: Date | null }[]>`
    select scope, ends_at from public.safety_actions
     where user_id = ${userId} and kind = 'restriction' and status = 'active'
       and starts_at <= now() and (ends_at is null or ends_at > now())
     order by ends_at desc nulls first limit 1`;
  return r ?? null;
}

export async function assertMayMessage(tx: Tx, user: SessionUser, restrictedChat: boolean) {
  const r = await activeRestriction(tx, user.id);
  if (!r) return;
  if (r.scope === "messaging" || r.scope === "account" || (r.scope === "restricted_chats" && restrictedChat)) {
    const until = r.ends_at ? ` until ${r.ends_at.toISOString().slice(0, 16).replace("T", " ")} UTC` : "";
    throw forbidden(`Messaging is paused for your account${until} after several messages were stopped by our safety checks. You can ask for a review under Trust & Safety.`);
  }
}

/**
 * Checks a chat message before it is stored. Throws SafetyBlock when the
 * message must not be sent; returns a notice or a review request otherwise.
 */
export async function screenMessage(
  tx: Tx,
  user: SessionUser,
  conversationId: string,
  body: string,
  chat: { restricted: boolean; minorInvolved: boolean },
): Promise<ScreenResult> {
  const result: ScreenResult = { notice: null, review: null };
  if (!body?.trim()) return result;

  const risk = assessRisk(body);
  const top = risk.findings[0];
  if (top && risk.confidence >= 0.75) {
    throw new SafetyBlock(`${risk.explanation} It was not sent and our safety team will review it.`, {
      type: "risk", userId: user.id, conversationId, confidence: risk.confidence, category: top.category, explanation: risk.explanation,
    });
  }
  if (top && risk.confidence >= 0.5) result.review = { category: top.category, explanation: risk.explanation };

  if (!chat.restricted) return result;

  let contact = detectContactInfo(body);
  let split = false;
  // Numbers or addresses split over several messages ("0176" … "1234567").
  const recent = await tx<{ body: string }[]>`
    select body from public.messages
     where conversation_id = ${conversationId} and sender_id = ${user.id} and kind = 'text' and status = 'visible'
       and created_at > now() - interval '10 minutes'
     order by created_at desc limit 3`;
  if (recent.length) {
    const combined = detectContactInfo([...recent.map((r) => r.body).reverse(), body].join(" "));
    const fresh = combined.findings.filter((f) => (f.kind === "phone" || f.kind === "email") && f.confidence >= 0.75);
    if (fresh.length && combined.confidence > contact.confidence + 0.1) {
      contact = { ...combined, explanation: `${combined.explanation.replace(/\.$/, "")}, split over several messages.` };
      split = true;
    }
  }

  const stop = contact.confidence >= 0.75 || (contact.confidence >= 0.5 && chat.minorInvolved);
  if (stop) {
    const signals = contact.findings.filter((f) => f.confidence >= 0.3).map((f) => f.kind + (f.bypass ? ":bypass" : ""));
    if (split) signals.push("split");
    throw new SafetyBlock(
      `${contact.explanation} To keep members safe, contact details can't be shared in chats with new contacts${chat.minorInvolved ? " or members under 18" : ""}. Keep talking here on TOGETHER.`,
      {
        type: "contact", userId: user.id, conversationId, confidence: contact.confidence, signals, explanation: contact.explanation,
        bypass: split || contact.findings.some((f) => f.bypass && f.confidence >= 0.5),
      },
    );
  }
  if (contact.confidence >= 0.5) {
    result.notice = `${contact.explanation} Only share contact details with people you know and trust.`;
    await asSystem((sys) => sys`
      insert into public.contact_filter_events (user_id, conversation_id, action, confidence, signals, explanation)
      values (${user.id}, ${conversationId}, 'notice', ${contact.confidence}, ${contact.findings.map((f) => f.kind)}, ${contact.explanation})`);
  }
  return result;
}

const RISK_REPORT_REASON: Record<RiskCategory, string> = {
  threat: "violence",
  harassment: "harassment",
  self_harm_incitement: "self_harm",
  scam: "scam",
  phishing: "scam",
  impersonation: "impersonation",
  grooming: "child_safety",
};

/** Files a system report so a moderator reviews a message (medium-risk messages that were sent). */
export async function queueReview(tx: Tx, user: SessionUser, messageId: string, review: NonNullable<ScreenResult["review"]>) {
  const reason = RISK_REPORT_REASON[review.category];
  await tx`
    insert into public.reports (reporter_id, target_type, target_id, target_user_id, reason, details, priority)
    values (null, 'message', ${messageId}, ${user.id}, ${reason}, ${`Automatic check: ${review.explanation}`}, ${reason === "child_safety" ? 0 : 1})`;
}

/**
 * Runs a message write and, when it is stopped, records the decision (in its
 * own transaction, since the message transaction rolled back) and applies the
 * next enforcement step. The error sent to the client carries the decision id
 * so the member can ask for a review.
 */
export async function withSafetyRecords<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof SafetyBlock)) throw e;
    const rec = e.record;
    const decision = await asSystem(async (tx) => {
      if (rec.type === "contact") {
        const [row] = await tx<{ id: string }[]>`
          insert into public.contact_filter_events (user_id, conversation_id, action, confidence, signals, explanation)
          values (${rec.userId}, ${rec.conversationId}, 'blocked', ${rec.confidence}, ${rec.signals}, ${rec.explanation})
          returning id`;
        const [{ n }] = await tx<{ n: number }[]>`
          select count(*)::int as n from public.contact_filter_events
           where user_id = ${rec.userId} and action = 'blocked' and created_at > now() - interval '24 hours'
             and coalesce(outcome, '') <> 'false_positive'`;
        // A single honest slip is just explained; bypass attempts and repeats count as violations.
        if (rec.bypass || n >= 3) {
          await recordViolation(tx, rec.userId, "contact_sharing", rec.bypass ? "Tried to get contact details past the safety filter." : "Repeatedly tried to share contact details with new contacts.", "restricted_chats");
        }
        return { id: row.id, kind: "contact_filter" as const };
      }
      const action = await recordViolation(tx, rec.userId, rec.category, rec.explanation, "messaging");
      const reason = RISK_REPORT_REASON[rec.category];
      await tx`
        insert into public.reports (reporter_id, target_type, target_id, target_user_id, reason, details, priority)
        values (null, 'user', ${rec.userId}, ${rec.userId}, ${reason},
                ${`Automatic check stopped a message in conversation ${rec.conversationId}: ${rec.explanation} (confidence ${rec.confidence})`},
                ${reason === "child_safety" || reason === "violence" ? 0 : 1})`;
      return { id: action.id, kind: "safety_action" as const };
    });
    e.fields = { decisionId: decision.id, decisionType: decision.kind };
    throw e;
  }
}

/**
 * The enforcement ladder. First violation in 7 days → warning. Third within 7
 * days → temporary restriction (24 h). Second restriction within 30 days →
 * human review (a priority report). Never a suspension or ban.
 */
export async function recordViolation(
  tx: Tx,
  userId: string,
  category: string,
  explanation: string,
  scope: "messaging" | "restricted_chats",
): Promise<{ id: string; kind: "warning" | "restriction" | "review" }> {
  const [counts] = await tx<{ warnings: number; restrictions: number; active: number; reviews: number }[]>`
    select
      count(*) filter (where kind = 'warning' and created_at > now() - interval '7 days')::int as warnings,
      count(*) filter (where kind = 'restriction' and created_at > now() - interval '30 days')::int as restrictions,
      count(*) filter (where kind = 'restriction' and status = 'active' and (ends_at is null or ends_at > now()))::int as active,
      count(*) filter (where kind = 'review' and created_at > now() - interval '30 days')::int as reviews
    from public.safety_actions
    where user_id = ${userId} and status <> 'overturned' and source = 'automatic'`;

  let kind: "warning" | "restriction" | "review" = "warning";
  if (counts.warnings >= 2) kind = counts.restrictions >= 1 ? "review" : "restriction";
  if (kind === "restriction" && counts.active > 0) kind = "warning";
  if (kind === "review" && counts.reviews > 0) kind = "warning";

  const text = kind === "warning"
    ? `Warning: ${explanation}`
    : kind === "restriction"
      ? `Messaging ${scope === "restricted_chats" ? "with new contacts " : ""}paused for ${RESTRICTION_HOURS} hours: ${explanation}`
      : `Sent to a moderator for review after repeated safety decisions: ${explanation}`;
  const [row] = await tx<{ id: string }[]>`
    insert into public.safety_actions (user_id, kind, scope, category, explanation, source, ends_at)
    values (${userId}, ${kind}, ${scope}, ${category}, ${text.slice(0, 600)}, 'automatic',
            ${kind === "restriction" ? new Date(Date.now() + RESTRICTION_HOURS * 3600_000) : null})
    returning id`;
  if (kind === "review") {
    await tx`
      insert into public.reports (reporter_id, target_type, target_id, target_user_id, reason, details, priority)
      values (null, 'user', ${userId}, ${userId}, 'other', ${`Repeated automatic safety decisions (${category}). Please review the member's recent decisions under safety_actions.`}, 1)`;
  }
  await audit(tx, null, `safety.${kind}`, { type: "user", id: userId }, { category, scope });
  return { id: row.id, kind };
}
