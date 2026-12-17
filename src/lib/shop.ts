/** TOGETHER Coins, the Shop, profile customization and Quests: names and types shared by browser and server. */
import type { Plan } from "./constants";

export const COSMETIC_KINDS = {
  banner: { label: "Banner", plural: "Banners", slot: "banner" },
  animated_banner: { label: "Animated banner", plural: "Animated banners", slot: "banner" },
  avatar_frame: { label: "Avatar frame", plural: "Avatar frames", slot: "frame" },
  avatar_decoration: { label: "Avatar decoration", plural: "Avatar decorations", slot: "decoration" },
  profile_background: { label: "Profile background", plural: "Profile backgrounds", slot: "background" },
  profile_effect: { label: "Profile effect", plural: "Profile effects", slot: "effect" },
  nameplate: { label: "Nameplate", plural: "Nameplates", slot: "nameplate" },
} as const;
export type CosmeticKind = keyof typeof COSMETIC_KINDS;
export const COSMETIC_KIND_KEYS = Object.keys(COSMETIC_KINDS) as CosmeticKind[];

export const COSMETIC_SLOTS = {
  banner: { label: "Banner", plural: "Banners", empty: "No banner" },
  frame: { label: "Avatar frame", plural: "Frames", empty: "No frame" },
  decoration: { label: "Avatar decoration", plural: "Decorations", empty: "No decoration" },
  background: { label: "Background", plural: "Backgrounds", empty: "Plain background" },
  effect: { label: "Profile effect", plural: "Effects", empty: "No effect" },
  nameplate: { label: "Nameplate", plural: "Nameplates", empty: "Plain name" },
} as const;
export type CosmeticSlot = keyof typeof COSMETIC_SLOTS;
export const COSMETIC_SLOT_KEYS = Object.keys(COSMETIC_SLOTS) as [CosmeticSlot, ...CosmeticSlot[]];

export const RARITIES = { common: "Common", rare: "Rare", epic: "Epic", legendary: "Legendary" } as const;
export type Rarity = keyof typeof RARITIES;

/**
 * `tone` says whether uploaded artwork is light or dark, so text on it stays readable.
 * `src` (with the "image" preset) points at artwork that ships with the app, see libraryArt.
 */
export type CosmeticDesign = { preset?: string; colors?: string[]; tone?: "light" | "dark"; src?: string };

/** Artwork that ships with the app in public/assets/shop/. Anything else is ignored. */
const LIBRARY_ART = /^\/assets\/shop\/(banners|avatar-frames)\/([a-z0-9_]{1,40})\.(webp|png)$/;

/** The app's own artwork for an item, or null. Banners also come in smaller copies for phones. */
export function libraryArt(design: CosmeticDesign | null | undefined): { src: string; srcSet?: string } | null {
  if (design?.preset !== "image" || typeof design.src !== "string") return null;
  const m = LIBRARY_ART.exec(design.src);
  if (!m) return null;
  if (m[1] !== "banners" || m[3] !== "webp") return { src: design.src };
  const base = `/assets/shop/banners/sizes/${m[2]}`;
  return { src: design.src, srcSet: `${base}-640.webp 640w, ${base}-1280.webp 1280w, ${design.src} 2172w` };
}

/** Everything needed to draw one cosmetic. */
export type Cosmetic = {
  id: string;
  kind: CosmeticKind;
  name: string;
  design: CosmeticDesign;
  assetUrl: string | null;
};

/** What a member currently shows. Missing slots are empty. */
export type Equipped = Partial<Record<CosmeticSlot, Cosmetic>>;

export type CollectionKind = "standard" | "seasonal" | "limited" | "exclusive";
export type ShopCollection = {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind: CollectionKind;
  endsAt: string | null;
};

export type ShopItem = Cosmetic & {
  slug: string;
  description: string;
  rarity: Rarity;
  price: number;
  /** Shop items need FREE or PREMIUM (legacy Plus and Master members count as PREMIUM). */
  planRequired: "free" | "premium";
  collectionId: string | null;
  featured: boolean;
  /** When this item leaves the shop (its own date or its collection's), if it does. */
  endsAt: string | null;
  /** Remaining copies, only for items with a limited number. */
  stockLeft: number | null;
  /** Can be bought right now (apart from coins and plan). */
  available: boolean;
  owned: boolean;
  /** The member's plan is high enough. */
  eligible: boolean;
};

export type ShopOverview = {
  balance: number;
  plan: Plan;
  items: ShopItem[];
  collections: ShopCollection[];
  equipped: Equipped;
};

export const COIN_KINDS = {
  subscription_reward: "Plan reward",
  reward_reversal: "Plan reward returned",
  quest_reward: "Quest reward",
  purchase: "Shop purchase",
  purchase_refund: "Purchase refunded",
  team_adjustment: "Adjustment by the TOGETHER team",
} as const;
export type CoinKind = keyof typeof COIN_KINDS;

export type CoinEntry = { id: string; amount: number; balanceAfter: number; kind: CoinKind; note: string; createdAt: string };

/** Coins for one paid period of a plan, as set by the owner. */
export type CoinReward = { plan: "premium" | "club" | "plus" | "master"; interval: "month" | "year"; coins: number };

export type CoinWallet = {
  balance: number;
  earned: number;
  spent: number;
  rewards: CoinReward[];
  entries: CoinEntry[];
  nextCursor: string | null;
};

export const QUEST_CATEGORIES = {
  daily: { label: "Daily", hint: "New every day at 00:00 UTC." },
  weekly: { label: "Weekly", hint: "New every Monday at 00:00 UTC." },
  special: { label: "Special", hint: "Once per member." },
  community: { label: "Community", hint: "Everyone's progress counts together." },
  limited: { label: "Limited time", hint: "Only until the timer ends." },
} as const;
export type QuestCategory = keyof typeof QUEST_CATEGORIES;

/** What a quest counts, and where a member can do it. */
export const QUEST_METRICS = {
  posts: { label: "Posts published", href: "/create", cta: "Write a post" },
  comments: { label: "Posts by others commented on", href: "/home", cta: "Open the feed" },
  likes: { label: "Posts by others liked", href: "/home", cta: "Open the feed" },
  follows: { label: "People followed", href: "/discover", cta: "Find people" },
  friends: { label: "Friends made", href: "/friends", cta: "Find friends" },
  people_messaged: { label: "Conversations written in", href: "/chats", cta: "Open messages" },
  communities_joined: { label: "Communities joined", href: "/communities", cta: "Browse communities" },
  community_posts: { label: "Posts in communities", href: "/communities", cta: "Open communities" },
  clubs_joined: { label: "Clubs joined", href: "/clubs", cta: "Browse clubs" },
  events_joined: { label: "Events signed up for", href: "/events", cta: "See events" },
  team_posts: { label: "Team searches posted", href: "/create", cta: "Start a team" },
  applications: { label: "Applications to teams", href: "/activities", cta: "See activities" },
  profile_steps: { label: "Profile steps finished", href: "/profile/edit", cta: "Edit profile" },
  feedback_useful: { label: "Feedback marked as useful", href: "/feedback", cta: "Open Feedback" },
} as const;
export type QuestMetric = keyof typeof QUEST_METRICS;

export type Quest = {
  id: string;
  category: QuestCategory;
  title: string;
  description: string;
  metric: QuestMetric;
  scope: "personal" | "shared";
  target: number;
  progress: number;
  /** Shared quests: the member took part. Always true for personal quests. */
  contributed: boolean;
  reward: number;
  startsAt: string | null;
  endsAt: string | null;
  /** When the current day or week ends, or the quest itself. */
  resetsAt: string | null;
  status: "open" | "ready" | "claimed";
  claimedAt: string | null;
};
