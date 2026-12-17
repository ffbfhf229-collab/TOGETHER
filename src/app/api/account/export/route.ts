import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { mediaUrl } from "@/server/storage";
import { audit } from "@/server/notify";
import { env } from "@/server/env";

/** GDPR Art. 15 / 20: everything we store about the member, as JSON. */
export const GET = handler({ auth: "user", limit: "export" }, async ({ user }) => {
  const data = await asSystem(async (tx) => {
    const id = user.id;
    const [account] = await tx`
      select id, email, role, status, plan, birth_date, age_verified, email_verified_at, guardian_email, guardian_consent_at,
             terms_accepted_at, privacy_accepted_at, policy_version, marketing_opt_in, created_at, last_active_at
        from public.users where id = ${id}`;
    const [profile] = await tx`select * from public.profiles where user_id = ${id}`;
    const [privacy] = await tx`select * from public.user_privacy_settings where user_id = ${id}`;
    return {
      exportedAt: new Date().toISOString(),
      service: { name: "TOGETHER", url: env.appUrl, controller: env.operator.name || null },
      account,
      profile,
      privacySettings: privacy ?? null,
      interests: await tx`select interest_id, created_at from public.user_interests where user_id = ${id}`,
      interestAffinity: await tx`select interest_id, score, updated_at from public.user_interest_affinity where user_id = ${id}`,
      media: (await tx<{ id: string; purpose: string; kind: string; mime: string; size_bytes: number; created_at: Date }[]>`
        select id, purpose, kind, mime, size_bytes, created_at from public.media where owner_id = ${id} and purpose <> 'verification'`)
        .map((m) => ({ ...m, url: `${env.appUrl}${mediaUrl(m.id)}` })),
      posts: await tx`select p.*, array(select media_id from public.post_media pm where pm.post_id = p.id order by position) as media from public.posts p where author_id = ${id}`,
      comments: await tx`select id, post_id, parent_id, body, status, created_at from public.comments where author_id = ${id}`,
      likes: await tx`select post_id, created_at from public.likes where user_id = ${id}`,
      savedPosts: await tx`select post_id, created_at from public.saved_posts where user_id = ${id}`,
      hiddenPosts: await tx`select post_id, created_at from public.hidden_posts where user_id = ${id}`,
      applications: await tx`select id, post_id, message, status, created_at from public.post_applications where applicant_id = ${id}`,
      follows: await tx`select f.followee_id, pr.nickname, f.created_at from public.follows f left join public.profiles pr on pr.user_id = f.followee_id where f.follower_id = ${id}`,
      friendRequests: await tx`select id, from_user, to_user, source, status, created_at, responded_at from public.friend_requests where from_user = ${id} or to_user = ${id}`,
      friends: await tx`select case when user_a = ${id} then user_b else user_a end as friend_id, created_at from public.friendships where user_a = ${id} or user_b = ${id}`,
      blocks: await tx`select blocked_id, created_at from public.blocks where blocker_id = ${id}`,
      reportsFiled: await tx`select id, target_type, target_id, reason, details, status, created_at from public.reports where reporter_id = ${id}`,
      safetyActions: await tx`select id, kind, scope, category, explanation, source, starts_at, ends_at, status, created_at from public.safety_actions where user_id = ${id}`,
      contactFilterDecisions: await tx`select id, action, confidence, signals, explanation, disputed_at, outcome, created_at from public.contact_filter_events where user_id = ${id}`,
      appeals: await tx`select id, target_type, target_id, message, quoted_text, status, resolution, created_at, handled_at from public.appeals where user_id = ${id}`,
      participantVerification: (await tx`select status, provider, age_band, verified_at, expires_at, failure_reason, updated_at from public.participant_verifications where user_id = ${id}`)[0] ?? null,
      assistantConversations: await tx`select c.id, c.title, c.created_at, coalesce(json_agg(json_build_object('role', m.role, 'body', m.body, 'created_at', m.created_at) order by m.created_at) filter (where m.id is not null), '[]') as messages from public.ai_conversations c left join public.ai_messages m on m.conversation_id = c.id where c.user_id = ${id} group by c.id`,
      conversations: await tx`select conversation_id, role, joined_at, last_read_at, muted, pinned_at, archived from public.conversation_members where user_id = ${id}`,
      messagesSent: await tx`select id, conversation_id, kind, body, media_id, shared_post_id, reply_to, status, created_at, edited_at from public.messages where sender_id = ${id}`,
      messageReactions: await tx`select message_id, emoji, created_at from public.message_reactions where user_id = ${id}`,
      communities: await tx`select community_id, role, status, joined_at from public.community_members where user_id = ${id}`,
      clubs: await tx`select club_id, role, status, message, joined_at from public.club_members where user_id = ${id}`,
      planetSearch: await tx`select filters, status, started_at, expires_at from public.friend_match_queue where user_id = ${id}`,
      planetMatches: await tx`select id, case when user_a = ${id} then user_b else user_a end as other_id, shared_interests,
                                     case when user_a = ${id} then a_decision else b_decision end as my_decision, status, created_at, decided_at
                                from public.friend_matches where user_a = ${id} or user_b = ${id}`,
      calls: await tx`select id, conversation_id, kind, status, (caller_id = ${id}) as outgoing, created_at, answered_at, ended_at
                        from public.calls where caller_id = ${id} or callee_id = ${id}`,
      preferences: await tx`select accent, motion, app_icon, notify, updated_at from public.user_preferences where user_id = ${id}`,
      clubApplications: await tx`select id, club_id, owner_legal_name, owner_role, owner_phone, status, decision_reason, decided_at, documents_purged_at, created_at
                                   from public.club_verifications where submitted_by = ${id}`,
      events: await tx`select event_id, status, created_at from public.event_participants where user_id = ${id}`,
      savedEvents: await tx`select event_id, created_at from public.saved_events where user_id = ${id}`,
      invitationsSent: await tx`select target_type, target_id, invitee_id, created_at from public.invites where inviter_id = ${id}`,
      invitationsReceived: await tx`select target_type, target_id, inviter_id, created_at from public.invites where invitee_id = ${id}`,
      subscriptions: await tx`select id, plan, club_id, source, status, current_period_end, cancel_at_period_end, canceled_at, created_at from public.subscriptions where user_id = ${id}`,
      payments: await tx`select id, kind, plan, amount_cents, currency, status, description, created_at from public.payments where user_id = ${id}`,
      promotions: await tx`select id, post_id, days, status, amount_cents, discount_percent, free_credit, starts_at, ends_at, created_at from public.promotions where user_id = ${id}`,
      coins: (await tx`select balance, lifetime_earned, lifetime_spent, updated_at from public.coin_wallets where user_id = ${id}`)[0] ?? null,
      coinTransactions: await tx`select id, amount, balance_after, kind, ref_type, ref_id, note, created_at from public.coin_transactions where user_id = ${id} order by id`,
      subscriptionCoinRewards: await tx`select plan, interval, period_start, period_end, coins, status, created_at, reversed_at from public.coin_subscription_rewards where user_id = ${id}`,
      shopPurchases: await tx`select p.id, i.name, i.kind, p.price_paid, p.created_at, p.refunded_at from public.shop_purchases p join public.shop_items i on i.id = p.item_id where p.user_id = ${id}`,
      profileCustomization: (await tx`select banner_id, frame_id, decoration_id, background_id, effect_id, nameplate_id, updated_at from public.profile_cosmetics where user_id = ${id}`)[0] ?? null,
      questRewards: await tx`select q.title, c.period_key, c.coins, c.created_at from public.quest_claims c join public.quests q on q.id = c.quest_id where c.user_id = ${id}`,
      feedback: await tx`select f.id, f.category, f.title, f.description, f.page, f.status, f.useful_at, f.created_at, f.updated_at,
                                exists (select 1 from public.feedback_screenshots s where s.feedback_id = f.id) as has_screenshot,
                                (select json_agg(json_build_object('kind', e.kind, 'status', e.to_status, 'message', e.message, 'created_at', e.created_at) order by e.id)
                                   from public.feedback_events e where e.feedback_id = f.id and not e.internal) as history
                           from public.feedback_submissions f where f.user_id = ${id}`,
      notifications: await tx`select type, entity_type, entity_id, data, read_at, created_at from public.notifications where user_id = ${id} order by created_at desc limit 1000`,
      sessions: await tx`select created_at, last_seen_at, expires_at, user_agent from public.sessions where user_id = ${id}`,
      securityLog: await tx`select action, target_type, created_at from public.audit_log where actor_id = ${id} or (target_type = 'user' and target_id = ${id}::text) order by created_at desc limit 500`,
    };
  });
  await asSystem((tx) => audit(tx, user.id, "account.export", { type: "user", id: user.id }), user.id);
  const name = `together-export-${user.nickname}-${new Date().toISOString().slice(0, 10)}.json`;
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
});
