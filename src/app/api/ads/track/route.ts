import { handler } from "@/server/api";
import { adTrackInput, trackAd } from "@/server/ads";

/** Counts a seen ad or a tap on it. The database drops anything it shouldn't count (see migration 0031). */
export const POST = handler({ body: adTrackInput, limit: "adTrack" }, async ({ user, db, body }) => db((tx) => trackAd(tx, user.plan, body)));
