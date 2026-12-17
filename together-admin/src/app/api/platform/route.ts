import { ownerRoute } from "@/server/http";
import { platformOverview, settingsBody, updateSettings } from "@/server/services/platform";
import { fullHealth } from "@/server/services/health";

export const GET = ownerRoute({}, async () => {
  const [platform, health] = await Promise.all([platformOverview(), fullHealth()]);
  return { ...platform, health };
});

/** Registrations and maintenance mode. */
export const PATCH = ownerRoute({ body: settingsBody, limit: 30 }, async ({ body, adminId, ip }) => updateSettings(body, { adminId, ip }));
