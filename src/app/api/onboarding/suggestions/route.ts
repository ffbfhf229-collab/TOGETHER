import { handler } from "@/server/api";
import { discover, starterCommunities } from "@/server/discover";

/**
 * Onboarding "Picked for you": people, communities, clubs and events that
 * match the interests and city the member just saved. Same rules as Discover;
 * an empty list means nothing real fits yet.
 */
export const GET = handler({ auth: "member" }, async ({ user, db }) =>
  db(async (tx) => {
    const [d, communities] = await Promise.all([discover(tx, user), starterCommunities(tx, user)]);
    return { people: d.people, clubs: d.clubs, events: d.events, communities, city: d.city };
  }),
);
