import "server-only";
import type { Tx } from "./db";
import { publish } from "./realtime";
import { notifyPrefOf } from "@/lib/preferences";

export type NotificationType =
  | "guardian_consent"
  | "friend_request"
  | "friend_accepted"
  | "follow"
  | "like"
  | "comment"
  | "reply"
  | "application"
  | "application_accepted"
  | "application_declined"
  | "participant_left"
  | "club_status"
  | "club_join"
  | "community_request"
  | "community_approved"
  | "community_role"
  | "event_registration"
  | "event_cancelled"
  | "event_updated"
  | "event_reminder"
  | "venue_status"
  | "content_removed"
  | "account_status"
  | "subscription"
  | "payment_failed"
  | "promotion"
  | "report_update"
  | "group_added"
  | "friend_match"
  | "call_missed"
  | "club_request"
  | "club_approved"
  | "club_announcement"
  | "support_request"
  | "invite"
  | "coins_reward"
  | "coins_reversed"
  | "feedback_update";

const SOCIAL_TYPES = new Set<NotificationType>(["friend_request", "friend_accepted", "follow", "like", "comment", "reply", "application", "application_accepted", "application_declined", "group_added", "event_registration", "community_request", "friend_match", "call_missed", "invite"]);

export async function notify(
  tx: Tx,
  n: {
    userId: string;
    type: NotificationType;
    actorId?: string | null;
    entityType?: string;
    entityId?: string | null;
    data?: Record<string, unknown>;
  },
) {
  if (n.actorId && n.actorId === n.userId) return;
  if (n.actorId) {
    const [rel] = await tx<{ b: boolean; cross_age: boolean }[]>`
      select app.is_blocked_between(${n.userId}, ${n.actorId}) as b,
             coalesce((select is_minor from public.members where id = ${n.userId})
                      <> (select is_minor from public.members where id = ${n.actorId}), false) as cross_age`;
    if (rel?.b) return;
    // Adults and minors never learn about each other through social notifications.
    if (rel?.cross_age && SOCIAL_TYPES.has(n.type)) return;
  }
  // The member switched this kind of notification off (Settings → Notifications).
  const pref = notifyPrefOf(n.type);
  if (pref) {
    const [w] = await tx<{ ok: boolean }[]>`select app.wants_notification(${n.userId}, ${pref}) as ok`;
    if (w && !w.ok) return;
  }
  // Collapse repeated likes from the same person on the same post.
  if (n.type === "like" && n.actorId && n.entityId) {
    const [exists] = await tx`
      select 1 from public.notifications
       where user_id = ${n.userId} and type = 'like' and actor_id = ${n.actorId} and entity_id = ${n.entityId}`;
    if (exists) return;
  }
  await tx`
    insert into public.notifications (user_id, type, actor_id, entity_type, entity_id, data)
    values (${n.userId}, ${n.type}, ${n.actorId ?? null}, ${n.entityType ?? null}, ${n.entityId ?? null}, ${tx.json((n.data ?? {}) as never)})`;
  await publish(tx, { to: [n.userId], type: "notification", data: { type: n.type } });
}

export async function audit(
  tx: Tx,
  actorId: string | null,
  action: string,
  target?: { type: string; id: string },
  details: Record<string, unknown> = {},
) {
  await tx`
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (${actorId}, ${action}, ${target?.type ?? null}, ${target?.id ?? null}, ${tx.json(details as never)})`;
}
