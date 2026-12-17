import { handler } from "@/server/api";
import { coinWallet } from "@/server/shop";

/** Balance, plan rewards and the Coin history (newest first, paged by `cursor`). */
export const GET = handler({}, async ({ user, db, query }) => db((tx) => coinWallet(tx, user, query.get("cursor"))));
