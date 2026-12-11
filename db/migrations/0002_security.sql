-- ════════════════════════════════════════════════════════════════════════════
-- TOGETHER · 0002 · Row Level Security
--
-- The application role `together_app` is created by the migration runner
-- (scripts/db/migrate.mjs) before this file runs. It owns no table, so every
-- policy below applies to it. The server sets app.user_id / app.ctx per
-- request (see src/server/db.ts); 'system' is used only by sign-up, sign-in,
-- Stripe webhooks and maintenance jobs.
--
-- RLS is the second line of defence: the API checks permissions first, and
-- these policies make sure a mistake there cannot leak or change another
-- member's private data.
-- ════════════════════════════════════════════════════════════════════════════

-- ─── Helpers (SECURITY DEFINER so policies don't recurse into RLS) ──────────

create or replace function app.staff_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.users
   where id = app.uid() and status = 'active' and role in ('admin', 'moderator')
$$;

create or replace function app.is_staff() returns boolean
language sql stable as $$
  select app.is_system() or app.staff_role() is not null
$$;

create or replace function app.is_admin() returns boolean
language sql stable as $$
  select app.is_system() or coalesce(app.staff_role() = 'admin', false)
$$;

create or replace function app.community_role(p_community uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.community_members
   where community_id = p_community and user_id = app.uid() and status = 'active'
$$;

create or replace function app.can_read_community(p_community uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.communities c
     where c.id = p_community
       and (c.visibility = 'public' and c.status = 'active'
            or exists (select 1 from public.community_members m
                        where m.community_id = c.id and m.user_id = app.uid() and m.status = 'active'))
  )
$$;

create or replace function app.club_role(p_club uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.club_members where club_id = p_club and user_id = app.uid()
$$;

create or replace function app.is_conversation_member(p_conversation uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.conversation_members
     where conversation_id = p_conversation and user_id = app.uid()
  )
$$;

create or replace function app.conversation_role(p_conversation uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.conversation_members
   where conversation_id = p_conversation and user_id = app.uid()
$$;

-- Read access to a conversation: members of a direct/group chat, or anyone who
-- can read the community a channel belongs to.
create or replace function app.can_read_conversation(p_conversation uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.conversations c
     where c.id = p_conversation
       and (
         (c.kind in ('direct', 'group') and exists (
            select 1 from public.conversation_members m
             where m.conversation_id = c.id and m.user_id = app.uid()))
         or (c.kind = 'channel' and app.can_read_community(c.community_id))
       )
  )
$$;

-- Write access: direct/group members, or active members of the channel's community.
create or replace function app.can_write_conversation(p_conversation uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.conversations c
     where c.id = p_conversation
       and (
         (c.kind in ('direct', 'group') and exists (
            select 1 from public.conversation_members m
             where m.conversation_id = c.id and m.user_id = app.uid()))
         or (c.kind = 'channel' and app.community_role(c.community_id) is not null)
       )
  )
$$;

create or replace function app.is_blocked_between(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.blocks
     where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)
  )
$$;

create or replace function app.is_post_author(p_post uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.posts where id = p_post and author_id = app.uid())
$$;

-- ─── Grants ─────────────────────────────────────────────────────────────────

grant usage on schema public, app to together_app;
grant select, insert, update, delete on all tables in schema public to together_app;
grant usage, select on all sequences in schema public to together_app;
grant execute on all functions in schema app to together_app;
revoke insert, update, delete on public.members from together_app;
alter default privileges in schema public grant select, insert, update, delete on tables to together_app;
alter default privileges in schema public grant usage, select on sequences to together_app;
alter default privileges in schema app grant execute on functions to together_app;

-- ─── Enable RLS everywhere ──────────────────────────────────────────────────

do $$
declare t text;
begin
  foreach t in array array[
    'users','profiles','user_privacy_settings','interests','user_interests','user_interest_affinity',
    'media','communities','community_members','community_channels','clubs','club_verifications',
    'club_members','posts','post_media','likes','comments','saved_posts','hidden_posts','post_views',
    'post_applications','follows','friend_requests','friendships','friend_search_actions','blocks',
    'reports','moderation_terms','audit_log','events','event_participants','saved_events',
    'conversations','conversation_members','messages','voice_participants','voice_signals',
    'subscriptions','payments','promotions','stripe_events','notifications','sessions','auth_tokens',
    'rate_limits'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ─── Accounts ───────────────────────────────────────────────────────────────

create policy users_select on public.users for select
  using (id = app.uid() or app.is_staff());
create policy users_insert on public.users for insert
  with check (app.is_system());
create policy users_update on public.users for update
  using (app.is_system() or app.is_staff())
  with check (app.is_system() or app.is_staff());
create policy users_delete on public.users for delete
  using (app.is_system());

create policy profiles_select on public.profiles for select
  using (app.uid() is not null or app.is_system());
create policy profiles_insert on public.profiles for insert
  with check (user_id = app.uid() or app.is_system());
create policy profiles_update on public.profiles for update
  using (user_id = app.uid() or app.is_staff())
  with check (user_id = app.uid() or app.is_staff());
create policy profiles_delete on public.profiles for delete
  using (app.is_system());

create policy privacy_select on public.user_privacy_settings for select
  using (app.uid() is not null or app.is_system());
create policy privacy_write on public.user_privacy_settings for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid() or app.is_system());

create policy sessions_system on public.sessions for all
  using (app.is_system()) with check (app.is_system());
create policy auth_tokens_system on public.auth_tokens for all
  using (app.is_system()) with check (app.is_system());
create policy rate_limits_all on public.rate_limits for all
  using (true) with check (true);

-- ─── Interests ──────────────────────────────────────────────────────────────

create policy interests_select on public.interests for select using (true);
create policy interests_admin on public.interests for all
  using (app.is_admin()) with check (app.is_admin());

create policy user_interests_select on public.user_interests for select
  using (app.uid() is not null or app.is_system());
create policy user_interests_write on public.user_interests for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid() or app.is_system());

create policy affinity_own on public.user_interest_affinity for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid() or app.is_system());

-- ─── Media ──────────────────────────────────────────────────────────────────
-- Private media (verification documents) is visible to its uploader and staff
-- only. Access to message images is checked again when the file is served.

create policy media_select on public.media for select
  using (not is_private or owner_id = app.uid() or app.is_staff());
create policy media_insert on public.media for insert
  with check (owner_id = app.uid() or app.is_system());
create policy media_delete on public.media for delete
  using (owner_id = app.uid() or app.is_staff());
create policy media_update on public.media for update
  using (app.is_system()) with check (app.is_system());

-- ─── Posts and interactions ─────────────────────────────────────────────────

create policy posts_select on public.posts for select
  using (status <> 'removed' or author_id = app.uid() or app.is_staff());
create policy posts_insert on public.posts for insert
  with check (author_id = app.uid());
create policy posts_update on public.posts for update
  using (author_id = app.uid() or app.is_staff())
  with check (author_id = app.uid() or app.is_staff());
create policy posts_delete on public.posts for delete
  using (author_id = app.uid() or app.is_staff() or app.is_system());

create policy post_media_select on public.post_media for select using (true);
create policy post_media_write on public.post_media for all
  using (app.is_post_author(post_id) or app.is_staff())
  with check (app.is_post_author(post_id));

create policy likes_select on public.likes for select using (app.uid() is not null or app.is_system());
create policy likes_write on public.likes for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid());

create policy comments_select on public.comments for select
  using (status = 'visible' or author_id = app.uid() or app.is_staff());
create policy comments_insert on public.comments for insert
  with check (author_id = app.uid());
create policy comments_update on public.comments for update
  using (author_id = app.uid() or app.is_post_author(post_id) or app.is_staff())
  with check (author_id = app.uid() or app.is_post_author(post_id) or app.is_staff());
create policy comments_delete on public.comments for delete
  using (author_id = app.uid() or app.is_staff() or app.is_system());

create policy saved_posts_own on public.saved_posts for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid());
create policy hidden_posts_own on public.hidden_posts for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid());
create policy post_views_own on public.post_views for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid());

create policy applications_select on public.post_applications for select
  using (applicant_id = app.uid() or app.is_post_author(post_id) or app.is_staff());
create policy applications_insert on public.post_applications for insert
  with check (applicant_id = app.uid());
create policy applications_update on public.post_applications for update
  using (applicant_id = app.uid() or app.is_post_author(post_id))
  with check (applicant_id = app.uid() or app.is_post_author(post_id));
create policy applications_delete on public.post_applications for delete
  using (app.is_system());

-- ─── Social graph ───────────────────────────────────────────────────────────

create policy follows_select on public.follows for select using (app.uid() is not null or app.is_system());
create policy follows_write on public.follows for all
  using (follower_id = app.uid() or app.is_system())
  with check (follower_id = app.uid());

create policy friend_requests_select on public.friend_requests for select
  using (from_user = app.uid() or to_user = app.uid() or app.is_staff());
create policy friend_requests_insert on public.friend_requests for insert
  with check (from_user = app.uid());
create policy friend_requests_update on public.friend_requests for update
  using (from_user = app.uid() or to_user = app.uid())
  with check (from_user = app.uid() or to_user = app.uid());
create policy friend_requests_delete on public.friend_requests for delete
  using (app.is_system());

create policy friendships_select on public.friendships for select using (app.uid() is not null or app.is_system());
create policy friendships_insert on public.friendships for insert
  with check (app.uid() in (user_a, user_b));
create policy friendships_delete on public.friendships for delete
  using (app.uid() in (user_a, user_b) or app.is_system());

create policy friend_search_own on public.friend_search_actions for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid());

create policy blocks_select on public.blocks for select
  using (blocker_id = app.uid() or blocked_id = app.uid() or app.is_staff());
create policy blocks_write on public.blocks for all
  using (blocker_id = app.uid() or app.is_system())
  with check (blocker_id = app.uid());

-- ─── Moderation ─────────────────────────────────────────────────────────────

create policy reports_select on public.reports for select
  using (reporter_id = app.uid() or app.is_staff());
create policy reports_insert on public.reports for insert
  with check (reporter_id = app.uid() or app.is_system());
create policy reports_update on public.reports for update
  using (app.is_staff()) with check (app.is_staff());

create policy moderation_terms_select on public.moderation_terms for select using (true);
create policy moderation_terms_admin on public.moderation_terms for all
  using (app.is_admin()) with check (app.is_admin());

create policy audit_select on public.audit_log for select using (app.is_staff());
create policy audit_insert on public.audit_log for insert with check (app.is_staff() or app.is_system() or actor_id = app.uid());

-- ─── Clubs ──────────────────────────────────────────────────────────────────

create policy clubs_select on public.clubs for select
  using (status = 'verified' or owner_id = app.uid() or app.club_role(id) is not null or app.is_staff());
create policy clubs_insert on public.clubs for insert
  with check (owner_id = app.uid() or app.is_system());
create policy clubs_update on public.clubs for update
  using (owner_id = app.uid() or app.club_role(id) in ('owner', 'manager') or app.is_staff())
  with check (owner_id = app.uid() or app.club_role(id) in ('owner', 'manager') or app.is_staff());
create policy clubs_delete on public.clubs for delete using (app.is_admin());

-- Verification files and identity details: the applicant and staff only.
create policy club_verifications_select on public.club_verifications for select
  using (submitted_by = app.uid() or app.is_staff());
create policy club_verifications_insert on public.club_verifications for insert
  with check (submitted_by = app.uid());
create policy club_verifications_update on public.club_verifications for update
  using (app.is_staff()) with check (app.is_staff());

create policy club_members_select on public.club_members for select using (app.uid() is not null or app.is_system());
create policy club_members_insert on public.club_members for insert
  with check (user_id = app.uid() or app.club_role(club_id) in ('owner', 'manager') or app.is_system());
create policy club_members_update on public.club_members for update
  using (app.club_role(club_id) = 'owner' or app.is_staff())
  with check (app.club_role(club_id) = 'owner' or app.is_staff());
create policy club_members_delete on public.club_members for delete
  using (user_id = app.uid() or app.club_role(club_id) in ('owner', 'manager') or app.is_staff());

-- ─── Communities ────────────────────────────────────────────────────────────

create policy communities_select on public.communities for select
  using (status = 'active' or owner_id = app.uid() or app.is_staff());
create policy communities_insert on public.communities for insert
  with check (owner_id = app.uid());
create policy communities_update on public.communities for update
  using (app.community_role(id) in ('owner', 'moderator') or app.is_staff())
  with check (app.community_role(id) in ('owner', 'moderator') or app.is_staff());
create policy communities_delete on public.communities for delete
  using (app.community_role(id) = 'owner' or app.is_admin());

create policy community_members_select on public.community_members for select
  using (app.uid() is not null or app.is_system());
create policy community_members_insert on public.community_members for insert
  with check (user_id = app.uid() or app.community_role(community_id) in ('owner', 'moderator'));
create policy community_members_update on public.community_members for update
  using (app.community_role(community_id) in ('owner', 'moderator') or app.is_staff())
  with check (app.community_role(community_id) in ('owner', 'moderator') or app.is_staff());
create policy community_members_delete on public.community_members for delete
  using (user_id = app.uid() or app.community_role(community_id) in ('owner', 'moderator') or app.is_staff());

create policy channels_select on public.community_channels for select
  using (app.can_read_community(community_id) or app.is_staff());
create policy channels_write on public.community_channels for all
  using (app.community_role(community_id) in ('owner', 'moderator') or app.is_staff())
  with check (app.community_role(community_id) in ('owner', 'moderator') or app.is_staff());

-- ─── Events ─────────────────────────────────────────────────────────────────

create policy events_select on public.events for select
  using (status <> 'removed' or creator_id = app.uid() or app.is_staff());
create policy events_insert on public.events for insert
  with check (creator_id = app.uid() and (
    (club_id is not null and app.club_role(club_id) in ('owner', 'manager')) or
    (community_id is not null and app.community_role(community_id) in ('owner', 'moderator'))
  ));
create policy events_update on public.events for update
  using (creator_id = app.uid()
         or (club_id is not null and app.club_role(club_id) in ('owner', 'manager'))
         or (community_id is not null and app.community_role(community_id) in ('owner', 'moderator'))
         or app.is_staff())
  with check (true);
create policy events_delete on public.events for delete using (app.is_admin());

create policy event_participants_select on public.event_participants for select
  using (app.uid() is not null or app.is_system());
create policy event_participants_write on public.event_participants for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid());

create policy saved_events_own on public.saved_events for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid());

-- ─── Conversations ──────────────────────────────────────────────────────────

create policy conversations_select on public.conversations for select
  using (app.can_read_conversation(id) or app.is_system());
create policy conversations_insert on public.conversations for insert
  with check (created_by = app.uid() or app.is_system());
create policy conversations_update on public.conversations for update
  using (app.is_conversation_member(id) or app.is_system())
  with check (app.is_conversation_member(id) or app.is_system());
create policy conversations_delete on public.conversations for delete
  using (app.is_system());

create policy conversation_members_select on public.conversation_members for select
  using (user_id = app.uid() or app.is_conversation_member(conversation_id) or app.is_system());
create policy conversation_members_insert on public.conversation_members for insert
  with check (
    app.is_system()
    or exists (select 1 from public.conversations c where c.id = conversation_id and c.created_by = app.uid())
    or (user_id = app.uid() and app.can_read_conversation(conversation_id))
    or app.conversation_role(conversation_id) in ('owner', 'admin')
  );
create policy conversation_members_update on public.conversation_members for update
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid() or app.is_system());
create policy conversation_members_delete on public.conversation_members for delete
  using (user_id = app.uid() or app.is_system()
         or app.conversation_role(conversation_id) in ('owner', 'admin'));

create policy messages_select on public.messages for select
  using (app.can_read_conversation(conversation_id) or app.is_staff());
create policy messages_insert on public.messages for insert
  with check ((sender_id = app.uid() and app.can_write_conversation(conversation_id)) or app.is_system());
create policy messages_update on public.messages for update
  using (sender_id = app.uid() or app.is_staff() or app.is_system()
         or exists (select 1 from public.conversations c
                     where c.id = conversation_id and c.kind = 'channel'
                       and app.community_role(c.community_id) in ('owner', 'moderator')))
  with check (true);

create policy voice_participants_select on public.voice_participants for select
  using (app.uid() is not null or app.is_system());
create policy voice_participants_write on public.voice_participants for all
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid());

create policy voice_signals_select on public.voice_signals for select
  using (to_user = app.uid() or from_user = app.uid() or app.is_system());
create policy voice_signals_insert on public.voice_signals for insert
  with check (from_user = app.uid());
create policy voice_signals_delete on public.voice_signals for delete
  using (to_user = app.uid() or from_user = app.uid() or app.is_system());

-- ─── Billing ────────────────────────────────────────────────────────────────

create policy subscriptions_select on public.subscriptions for select
  using (user_id = app.uid() or app.is_staff());
create policy subscriptions_write on public.subscriptions for all
  using (app.is_system() or app.is_admin())
  with check (app.is_system() or app.is_admin());

create policy payments_select on public.payments for select
  using (user_id = app.uid() or app.is_staff());
create policy payments_write on public.payments for all
  using (app.is_system()) with check (app.is_system());

create policy promotions_select on public.promotions for select
  using (user_id = app.uid() or app.is_staff() or app.is_system());
create policy promotions_insert on public.promotions for insert
  with check (user_id = app.uid() and status = 'pending_payment' or app.is_system());
create policy promotions_update on public.promotions for update
  using (app.is_system() or app.is_admin()) with check (app.is_system() or app.is_admin());

create policy stripe_events_system on public.stripe_events for all
  using (app.is_system()) with check (app.is_system());

-- ─── Notifications ──────────────────────────────────────────────────────────

create policy notifications_select on public.notifications for select
  using (user_id = app.uid() or app.is_system());
create policy notifications_insert on public.notifications for insert
  with check (app.uid() is not null or app.is_system());
create policy notifications_update on public.notifications for update
  using (user_id = app.uid() or app.is_system())
  with check (user_id = app.uid() or app.is_system());
create policy notifications_delete on public.notifications for delete
  using (user_id = app.uid() or app.is_system());

grant select on public.members to together_app;
