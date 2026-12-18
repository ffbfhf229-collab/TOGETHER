import "server-only";
import { asSystem } from "./db";
import { deleteStored } from "./storage";
import { cleanupRateLimits } from "./rate-limit";
import { audit } from "./notify";
import { expirePlanet } from "./planet";
import { expireCalls } from "./calls";
import { sendEventReminders } from "./reminders";
import { recordJobRun } from "./platform";
import { drainFirebaseDeletions } from './firebase-cleanup';

/** Verification documents are deleted this many days after a decision (GDPR data minimisation). */
export const VERIFICATION_RETENTION_DAYS = 30;

let running = false;

/**
 * Periodic housekeeping. Runs inside the web server process (see
 * src/instrumentation.ts) every few minutes; every step is idempotent.
 */
export async function runMaintenance() {
  if (running) return;
  running = true;
  // Last run, duration and failures appear in TOGETHER ADMIN → Platform Control.
  const startedAt = Date.now();
  let failure: unknown = null;
  try {
    await cleanupRateLimits();
    await drainFirebaseDeletions();
    await asSystem(async (tx) => {
      await tx`delete from public.sessions where expires_at < now()`;
      await tx`delete from public.invites where created_at < now() - interval '90 days'`;
      await tx`delete from public.auth_tokens where expires_at < now() - interval '7 days' or (used_at is not null and used_at < now() - interval '7 days')`;
      await tx`delete from public.voice_participants where last_seen_at < now() - interval '2 minutes'`;
      await tx`delete from public.voice_signals where created_at < now() - interval '5 minutes'`;
      await tx`update public.users set status = 'active', suspended_until = null, status_reason = null
                where status = 'suspended' and suspended_until is not null and suspended_until < now()`;

      // Promotions and plans that ran out.
      await tx`update public.promotions set status = 'expired' where status = 'active' and ends_at < now()`;
      await tx`update public.promotions set status = 'cancelled' where status = 'pending_payment' and created_at < now() - interval '2 days'`;
      await tx`update public.subscriptions set status = 'canceled', canceled_at = coalesce(canceled_at, now())
                where source = 'admin_grant' and status = 'active' and current_period_end is not null and current_period_end < now()`;
      await tx`select app.refresh_user_plan(id) from public.users where plan <> 'free'`;
      await tx`select app.refresh_club_plan(id) from public.clubs where plan_active`;

      // Old activity data nobody needs any more.
      await tx`delete from public.post_views where viewed_at < now() - interval '90 days'`;
      await tx`delete from public.notifications where created_at < now() - interval '180 days'`;
      await tx`delete from public.friend_search_actions where created_at < now() - interval '30 days'`;
      // Per-member ad counts (daily cap only) go after 14 days, as the privacy policy says.
      await tx`select app.ad_prune()`;
      // Trust & Safety and AI retention: contact-filter decisions keep no message text and go after 90 days
      // (disputed ones once reviewed); AI conversations untouched for 180 days are deleted; restrictions end.
      await tx`delete from public.contact_filter_events where created_at < now() - interval '90 days' and (disputed_at is null or outcome is not null)`;
      await tx`delete from public.ai_conversations where updated_at < now() - interval '180 days'`;
      await tx`update public.safety_actions set status = 'lifted' where status = 'active' and kind = 'restriction' and ends_at is not null and ends_at < now()`;
      // Earlier versions of edited messages are kept for moderators for 30 days, longer only while a report is open.
      await tx`
        delete from public.message_edits e where e.created_at < now() - interval '30 days'
           and not exists (select 1 from public.reports r where r.target_type = 'message' and r.target_id = e.message_id and r.status in ('open', 'reviewing'))`;

      // Planet searches, matches and intro chats; calls that were never answered.
      await expirePlanet(tx);
      await expireCalls(tx);
      await tx`delete from public.call_signals where created_at < now() - interval '10 minutes'`;
    });
    await purgeVerificationDocuments();
    // "Starts tomorrow" / "starts in an hour" for people going to an event.
    // Its own transaction: a problem here never undoes the housekeeping above.
    const remindersAt = Date.now();
    try {
      await asSystem((tx) => sendEventReminders(tx));
      await recordJobRun("event_reminders", remindersAt, null);
    } catch (e) {
      console.error("[maintenance] event reminders failed:", e);
      await recordJobRun("event_reminders", remindersAt, e);
    }
  } catch (e) {
    failure = e;
    console.error("[maintenance]", e);
  } finally {
    await recordJobRun("maintenance", startedAt, failure);
    running = false;
  }
}

/** Deletes ID and authorisation documents once a club application was decided. */
export async function purgeVerificationDocuments() {
  const keys = await asSystem(async (tx) => {
    const rows = await tx<{ id: string; club_id: string; docs: string[] }[]>`
      select id, club_id, array_remove(array[identity_doc_id, authorization_doc_id, existence_doc_id], null)::text[] as docs
        from public.club_verifications
       where documents_purged_at is null and decided_at is not null
         and decided_at < now() - make_interval(days => ${VERIFICATION_RETENTION_DAYS})
       limit 200`;
    const out: string[] = [];
    for (const r of rows) {
      if (r.docs.length) {
        const media = await tx<{ storage_key: string }[]>`delete from public.media where id = any(${r.docs}::uuid[]) returning storage_key`;
        out.push(...media.map((m) => m.storage_key));
      }
      await tx`update public.club_verifications set documents_purged_at = now() where id = ${r.id}`;
      await audit(tx, null, "verification_documents.purged", { type: "club", id: r.club_id }, { files: r.docs.length });
    }
    return out;
  });
  if (keys.length) await deleteStored(keys);
}
