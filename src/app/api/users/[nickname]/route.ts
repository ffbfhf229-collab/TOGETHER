import { handler } from "@/server/api";
import { getProfile } from "@/server/profiles";
import { notFound } from "@/server/errors";

export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  const profile = await db((tx) => getProfile(tx, user, params.nickname));
  if (!profile) throw notFound("This member doesn't exist or isn't available.");
  return { profile };
});
