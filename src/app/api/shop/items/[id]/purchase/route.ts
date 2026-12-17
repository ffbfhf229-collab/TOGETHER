import { handler, requireGuardianConsent } from "@/server/api";
import { idSchema, purchaseSchema } from "@/lib/validation";
import { purchaseItem } from "@/server/shop";

/** Buys a cosmetic with Coins. Price, balance, plan, stock and ownership are checked in the database, in one transaction. */
export const POST = handler({ body: purchaseSchema, limit: "purchase" }, async ({ user, db, params, body }) => {
  requireGuardianConsent(user);
  const id = idSchema.parse(params.id);
  return db((tx) => purchaseItem(tx, id, body.price));
});
