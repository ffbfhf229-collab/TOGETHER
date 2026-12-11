import { handler } from "@/server/api";
import { privacySchema } from "@/lib/validation";

export const GET = handler({ auth: "user" }, async ({ user, db }) => {
  const [settings] = await db((tx) => tx`
    select invisible, friend_requests_from, profile_visibility, posts_visibility, clubs_visibility, events_visibility, messages_from,
           show_city, show_age, show_online, email_notifications
      from public.user_privacy_settings where user_id = ${user.id}`);
  return { settings };
});

export const PATCH = handler({ auth: "member", limit: "settings", body: privacySchema }, async ({ body, user, db }) => {
  const set = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
  if (Object.keys(set).length) {
    await db((tx) => tx`update public.user_privacy_settings set ${tx(set as Record<string, never>)} where user_id = ${user.id}`);
  }
  return { ok: true };
});
