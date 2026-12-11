-- ════════════════════════════════════════════════════════════════════════════
-- TOGETHER · 0008 · Per-type notification preferences
--
-- Notifications are created in the sender's context, which can't read the
-- recipient's preferences under RLS. This security-definer function answers
-- only "does this member want notifications of this category?".
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.wants_notification(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (p.notify ->> p_key)::boolean from public.user_preferences p where p.user_id = p_user), true)
$$;

grant execute on function app.wants_notification(uuid, text) to together_app;
