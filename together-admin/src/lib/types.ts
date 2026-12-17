/**
 * Response types for the browser, derived from the server services. These are
 * type-only imports: nothing from the server is bundled into the client.
 */
import type { overview, analytics } from "@/server/services/stats";
import type { financeSummary, transactions, payoutsAndMonths, subscriptions } from "@/server/services/stripe";
import type { listUsers, userProfile } from "@/server/services/users";
import type { moderationOverview } from "@/server/services/moderation";
import type { platformOverview, listAnnouncements, listReleases } from "@/server/services/platform";
import type { fullHealth } from "@/server/services/health";
import type { deployOverview } from "@/server/services/deploy";
import type { securitySummary, securityList } from "@/server/services/security";

/** What JSON.stringify makes of a value: dates become strings. */
export type Json<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Json<U>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T;

type R<F extends (...a: never[]) => unknown> = Json<Awaited<ReturnType<F>>>;

export type Overview = R<typeof overview>;
export type Analytics = R<typeof analytics>;
export type Payments = {
  range: { key: string; label: string; start: string; end: string };
  summary: R<typeof financeSummary>;
  transactions: R<typeof transactions>;
  finance: R<typeof payoutsAndMonths>;
};
export type Subscriptions = R<typeof subscriptions>;
export type UserList = R<typeof listUsers>;
export type UserProfile = R<typeof userProfile>;
export type Moderation = R<typeof moderationOverview>;
export type Platform = R<typeof platformOverview> & { health: R<typeof fullHealth> };
export type Health = R<typeof fullHealth>;
export type Announcement = R<typeof listAnnouncements>[number];
export type Release = R<typeof listReleases>[number];
export type Deploys = R<typeof deployOverview>;
export type Security = { summary: R<typeof securitySummary>; list: R<typeof securityList> };
