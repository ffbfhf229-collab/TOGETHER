/**
 * TOGETHER subscription catalog: the one place for plans, prices, intervals
 * and benefits.
 *
 *   FREE               €0, free forever, every new member starts here. No Stripe.
 *   TOGETHER PREMIUM   for a member: €2.99 a month, yearly price set separately.
 *   TOGETHER CLUB      for a verified club (paid by its owner): €9.99 a month.
 *
 * PREMIUM and CLUB are two separate subscriptions: PREMIUM upgrades a person's
 * own account, CLUB lists and runs one verified club. A club owner can have
 * either, both or neither.
 *
 * Amounts here are the defaults the pages show. What Stripe actually charges is
 * the Stripe Price named in the environment (STRIPE_PRICE_PREMIUM_MONTHLY, …);
 * when the server can read that Price, its amount is shown instead, so the page
 * never shows a price Stripe wouldn't charge. PREMIUM_PRICE_*_CENTS and
 * CLUB_PRICE_*_CENTS override the defaults without a code change. Paid checkout
 * for a plan stays off until its Stripe Product and Price IDs are set
 * (src/server/billing.ts → planOffers).
 *
 * PLUS and MASTER are no longer sold. Members who still have one of those
 * subscriptions keep exactly what they paid for until Stripe ends it
 * (LEGACY_PLANS); nothing in the UI offers them any more.
 */

/** Plans that are sold. */
export type PaidPlan = "premium" | "club";
/** Old member tiers that only existing subscriptions can still carry. */
export type LegacyPlan = "plus" | "master";
/** A member's own effective plan (public.users.plan, kept in sync by the database). */
export type Plan = "free" | "premium" | LegacyPlan;
/** Values of public.subscriptions.plan, including legacy rows. */
export type SubscriptionPlan = PaidPlan | LegacyPlan;
export type BillingInterval = "month" | "year";

/** What a member's own plan unlocks. CLUB benefits belong to the club, not to a person. */
export type Entitlements = {
  /** Posts per rolling week; null = unlimited. */
  postsPerWeek: number | null;
  /** Profile cover, accent colour and a pinned post. */
  profileExtras: boolean;
  bioLimit: number;
  interestLimit: number;
  /** Text channels in a community the member owns. */
  communityChannels: number;
  /** Discount on paid promotions, in percent. */
  promotionDiscountPercent: number;
  /** Free one-day post promotions per calendar month. */
  freePromotionsPerMonth: number;
  /** Never shown ads. Enforced on the server and in the database (app.ad_viewer). */
  adFree: boolean;
};

export type PlanInfo = {
  id: Plan | "club";
  name: string;
  /** Who the plan is for, in a few words. */
  audience: string;
  tagline: string;
  /** Default display prices in cents (see the note at the top). null = not offered. */
  monthlyCents: number | null;
  yearlyCents: number | null;
  /** What the plan pages list; keep it in line with `entitlements`. */
  features: string[];
  entitlements: Entitlements;
  /** No longer sold; only kept for existing subscriptions. */
  legacy: boolean;
};

const FREE_ENTITLEMENTS: Entitlements = {
  postsPerWeek: 2,
  profileExtras: false,
  bioLimit: 160,
  interestLimit: 10,
  communityChannels: 6,
  promotionDiscountPercent: 0,
  freePromotionsPerMonth: 0,
  adFree: false,
};

const PREMIUM_ENTITLEMENTS: Entitlements = {
  postsPerWeek: null,
  profileExtras: true,
  bioLimit: 500,
  interestLimit: 20,
  communityChannels: 25,
  promotionDiscountPercent: 5,
  freePromotionsPerMonth: 1,
  adFree: true,
};

/** The plans the app offers. */
export const PLANS: Record<"free" | PaidPlan, PlanInfo> = {
  free: {
    id: "free",
    name: "Free",
    audience: "For everyone, forever",
    tagline: "Everything you need to find your people.",
    monthlyCents: 0,
    yearlyCents: 0,
    entitlements: FREE_ENTITLEMENTS,
    legacy: false,
    features: [
      "2 posts per week",
      "Find Friends search",
      "Join events, clubs and communities",
      "Unlimited chats",
      "Create communities (basic)",
      "Clearly labelled ads while browsing",
    ],
  },
  premium: {
    id: "premium",
    name: "TOGETHER PREMIUM",
    audience: "For your own account",
    tagline: "Unlimited posting and a profile that stands out.",
    monthlyCents: 299,
    yearlyCents: null,
    entitlements: PREMIUM_ENTITLEMENTS,
    legacy: false,
    features: [
      "No ads",
      "Unlimited posts",
      "Profile cover image, accent colour and a pinned post",
      "Longer bio (500 characters) and 20 interests",
      "Up to 25 channels in your communities",
      "1 free post promotion every month, 5% off all promotions",
      "PREMIUM badge",
    ],
  },
  club: {
    id: "club",
    name: "TOGETHER CLUB",
    audience: "For one verified club, paid by its owner",
    tagline: "Run your verified club on TOGETHER.",
    monthlyCents: 999,
    yearlyCents: null,
    // A club plan doesn't change its owner's own plan.
    entitlements: FREE_ENTITLEMENTS,
    legacy: false,
    features: [
      "Your verified club listed publicly",
      "Club management tools",
      "Club events with registration",
      "Member management",
      "Club announcements in the feed",
    ],
  },
};

/** Display order on pricing pages. */
export const PLAN_ORDER = ["free", "premium", "club"] as const;
/** Plans a member subscribes to for themself (the CLUB plan is bought for a club). */
export const MEMBER_PLANS = ["free", "premium"] as const;

/**
 * Old member tiers, kept only so existing subscribers keep their benefits. Not
 * sold, not shown on pricing pages. Remove an entry only once no subscription
 * row with that plan is active any more (docs/PREMIUM_AND_LAUNCH_REPORT.md).
 */
export const LEGACY_PLANS: Record<LegacyPlan, PlanInfo> = {
  plus: {
    id: "plus",
    name: "Plus (legacy)",
    audience: "No longer offered",
    tagline: "No longer offered. Your subscription keeps working until it ends.",
    monthlyCents: null,
    yearlyCents: null,
    legacy: true,
    features: ["5 posts per week", "Profile extras", "No ads"],
    entitlements: { ...FREE_ENTITLEMENTS, adFree: true, postsPerWeek: 5, profileExtras: true, bioLimit: 500, interestLimit: 20, communityChannels: 25 },
  },
  master: {
    id: "master",
    name: "Master (legacy)",
    audience: "No longer offered",
    tagline: "No longer offered. Your subscription keeps working until it ends.",
    monthlyCents: null,
    yearlyCents: null,
    legacy: true,
    features: ["Unlimited posts", "Profile extras", "1 free post promotion a month, 5% off promotions", "No ads"],
    entitlements: PREMIUM_ENTITLEMENTS,
  },
};

export function planInfo(plan: Plan | SubscriptionPlan | string | null | undefined): PlanInfo {
  if (plan === "free" || plan === "premium" || plan === "club") return PLANS[plan];
  if (plan === "plus" || plan === "master") return LEGACY_PLANS[plan];
  return PLANS.free;
}

export const planName = (plan: Plan | SubscriptionPlan | string | null | undefined) => planInfo(plan).name;
export const entitlements = (plan: Plan) => planInfo(plan).entitlements;
/** The member pays for (or was granted) a plan of their own. */
export const isPaidPlan = (plan: Plan) => plan !== "free";
export const isLegacyPlan = (plan: string | null | undefined): plan is LegacyPlan => plan === "plus" || plan === "master";

export const hasProfileExtras = (plan: Plan) => entitlements(plan).profileExtras;
export const bioLimit = (plan: Plan) => entitlements(plan).bioLimit;
export const interestLimit = (plan: Plan) => entitlements(plan).interestLimit;
export const postsPerWeek = (plan: Plan) => entitlements(plan).postsPerWeek;
export const isAdFree = (plan: Plan) => entitlements(plan).adFree;

/**
 * What the server tells pages about a paid plan. `cents` is what Stripe
 * charges (or the configured display amount while Stripe can't be asked);
 * `available` says checkout for that interval can start.
 */
export type IntervalOffer = { available: boolean; cents: number | null };
export type PlanOffer = { plan: PaidPlan; available: boolean; currency: string; month: IntervalOffer; year: IntervalOffer };
export type PlanOffers = Record<PaidPlan, PlanOffer>;

/** Promotion prices in cents, by number of days. */
export const PROMOTION_PRICES: Record<1 | 3 | 7, number> = { 1: 199, 3: 499, 7: 999 };

export const formatEuro = (cents: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);

export const formatMoney = (cents: number, currency = "eur") =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
