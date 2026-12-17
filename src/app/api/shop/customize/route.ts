import { handler, requireGuardianConsent } from "@/server/api";
import { customizeSchema } from "@/lib/validation";
import { applyCosmetic } from "@/server/shop";

/** Shows an owned cosmetic on the profile, or clears a spot (itemId null). */
export const PUT = handler({ body: customizeSchema, limit: "settings" }, async ({ user, db, body }) => {
  requireGuardianConsent(user);
  return { equipped: await db((tx) => applyCosmetic(tx, user, body.slot, body.itemId)) };
});
