import { handler, requireGuardianConsent } from "@/server/api";
import { idSchema } from "@/lib/validation";
import { claimQuest } from "@/server/shop";

/** Pays a finished quest. Progress is counted again in the database and each period pays once. */
export const POST = handler({ limit: "questClaim" }, async ({ user, db, params }) => {
  requireGuardianConsent(user);
  const id = idSchema.parse(params.id);
  return db((tx) => claimQuest(tx, id));
});
