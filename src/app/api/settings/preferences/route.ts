import { z } from "zod";
import { handler } from "@/server/api";
import { ACCENT_KEYS, APP_ICON_KEYS, DENSITY_PREFS, GLASS_PREFS, MOTION_PREFS, NOTIFY_PREF_KEYS, normalizePreferences, type NotifyPref } from "@/lib/preferences";

const schema = z.object({
  accent: z.enum(ACCENT_KEYS).optional(),
  motion: z.enum(MOTION_PREFS).optional(),
  glass: z.enum(GLASS_PREFS).optional(),
  density: z.enum(DENSITY_PREFS).optional(),
  appIcon: z.enum(APP_ICON_KEYS).optional(),
  notify: z.partialRecord(z.enum(NOTIFY_PREF_KEYS as [NotifyPref, ...NotifyPref[]]), z.boolean()).optional(),
});

type Row = { accent: string | null; motion: string; glass: string; density: string; app_icon: string; notify: Record<string, unknown> };

export const GET = handler({ auth: "user" }, async ({ user, db }) => {
  const [row] = await db((tx) => tx<Row[]>`select accent, motion, glass, density, app_icon, notify from public.user_preferences where user_id = ${user.id}`);
  return { preferences: normalizePreferences(row) };
});

export const PATCH = handler({ auth: "user", limit: "settings", body: schema }, async ({ user, db, body }) => {
  const row = await db(async (tx) => {
    await tx`insert into public.user_preferences (user_id) values (${user.id}) on conflict (user_id) do nothing`;
    const [r] = await tx<Row[]>`
      update public.user_preferences
         set accent = coalesce(${body.accent ?? null}::text, accent),
             motion = coalesce(${body.motion ?? null}::text, motion),
             glass = coalesce(${body.glass ?? null}::text, glass),
             density = coalesce(${body.density ?? null}::text, density),
             app_icon = coalesce(${body.appIcon ?? null}::text, app_icon),
             notify = notify || ${tx.json((body.notify ?? {}) as never)}::jsonb
       where user_id = ${user.id}
       returning accent, motion, glass, density, app_icon, notify`;
    return r;
  });
  return { preferences: normalizePreferences(row) };
});
