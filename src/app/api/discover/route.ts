import { handler } from "@/server/api";
import { discover } from "@/server/discover";

/** Discovery areas for the feed: people you may know, clubs, events near you, popular discussions. */
export const GET = handler({ auth: "member" }, async ({ user, db }) => db((tx) => discover(tx, user)));
