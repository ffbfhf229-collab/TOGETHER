import { handler } from "@/server/api";
import { locationSchema } from "@/lib/validation";

/**
 * Stores an approximate location (rounded to 0.1°, about 11 km) used only by the
 * distance filter in Find Friends. It is never shown to other members.
 */
export const PUT = handler({ auth: "member", body: locationSchema }, async ({ body, user, db }) => {
  const lat = Math.round(body.lat * 10) / 10;
  const lng = Math.round(body.lng * 10) / 10;
  await db((tx) => tx`update public.profiles set geo_lat = ${lat}, geo_lng = ${lng} where user_id = ${user.id}`);
  return { ok: true };
});

export const DELETE = handler({ auth: "member" }, async ({ user, db }) => {
  await db((tx) => tx`update public.profiles set geo_lat = null, geo_lng = null where user_id = ${user.id}`);
  return { ok: true };
});
