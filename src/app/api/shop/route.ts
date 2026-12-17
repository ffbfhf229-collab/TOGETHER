import { handler } from "@/server/api";
import { shopOverview } from "@/server/shop";

/** Items on sale, the member's own cosmetics, what they wear and their balance. */
export const GET = handler({}, async ({ user, db }) => db((tx) => shopOverview(tx, user)));
