import { handler } from "@/server/api";
import { portalUrl } from "@/server/billing";

export const POST = handler({ auth: "user", limit: "checkout" }, async ({ user }) => {
  return { url: await portalUrl(user) };
});
