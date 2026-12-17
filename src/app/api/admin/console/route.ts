import { handler } from "@/server/api";
import { adminConsoleUrl } from "@/server/admin-console";
import { forbidden, badRequest } from "@/server/errors";
import { audit } from "@/server/notify";
import { env } from "@/server/env";

/** A launcher, never an SSO bridge. The console independently authorizes its owner. */
export const POST = handler({ auth: "admin" }, async ({ req, user, db }) => {
  if (user.status !== "active") throw forbidden("An active administrator account is required.");
  if (req.headers.get("origin") !== new URL(env.appUrl).origin) throw forbidden("Open the console from TOGETHER.");
  const url = adminConsoleUrl();
  if (!url) throw badRequest("The admin dashboard address has not been configured.");
  await db((tx) => audit(tx, user.id, "admin.console.open", undefined, { destination: new URL(url).origin }));
  return Response.json({ url }, { headers: { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" } });
});
