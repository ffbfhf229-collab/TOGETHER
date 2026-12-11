/** Product constants shared by the server and the browser. */

export const APP_NAME = "TOGETHER";
export const POLICY_VERSION = "2026-12-07";

export type Plan = "free" | "plus" | "master";
export type PaidPlan = "plus" | "master" | "club";

export const PLANS: Record<
  "free" | PaidPlan,
  { name: string; priceCents: number; tagline: string; features: string[]; postsPerWeek: number | null }
> = {
  free: {
    name: "Free",
    priceCents: 0,
    tagline: "Everything you need to find your people.",
    postsPerWeek: 2,
    features: [
      "2 posts per week",
      "Find Friends search",
      "Join events and clubs",
      "Unlimited chats",
      "Create communities (basic)",
    ],
  },
  plus: {
    name: "Plus",
    priceCents: 299,
    tagline: "More posts and a profile that stands out.",
    postsPerWeek: 5,
    features: [
      "5 posts per week",
      "Profile cover image and accent colour",
      "Pin a post to your profile",
      "Longer bio (500 characters) and 20 interests",
      "Plus badge",
    ],
  },
  master: {
    name: "Master",
    priceCents: 799,
    tagline: "Unlimited posting and reach.",
    postsPerWeek: null,
    features: [
      "Unlimited posts",
      "1 free post promotion every month",
      "5% off every promotion",
      "Everything in Plus",
      "Master badge",
    ],
  },
  club: {
    name: "Club",
    priceCents: 999,
    tagline: "Run a verified club on TOGETHER.",
    postsPerWeek: null,
    features: [
      "Publish and keep a verified club",
      "Club management tools",
      "Club events with registration",
      "Member management",
      "Club announcements in the feed",
    ],
  },
};

export const hasProfileExtras = (plan: Plan) => plan === "plus" || plan === "master";
export const bioLimit = (plan: Plan) => (hasProfileExtras(plan) ? 500 : 160);
export const interestLimit = (plan: Plan) => (hasProfileExtras(plan) ? 20 : 10);

/** Promotion prices in cents, by number of days. */
export const PROMOTION_PRICES: Record<1 | 3 | 7, number> = { 1: 199, 3: 499, 7: 999 };
export const MASTER_PROMOTION_DISCOUNT = 5;

export const formatEuro = (cents: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);

export const GOALS = [
  { id: "find_friends", label: "Find friends", description: "Meet people who share your interests" },
  { id: "find_club", label: "Find a club", description: "Join a verified local club" },
  { id: "find_team", label: "Find activities", description: "Games, sports, study sessions, walks" },
  { id: "join_communities", label: "Join communities", description: "Chat in groups around a topic" },
  { id: "create_community", label: "Create a community", description: "Start your own group" },
  { id: "create_club", label: "Create a club", description: "Bring your organisation here" },
] as const;
export type Goal = (typeof GOALS)[number]["id"];
export const GOAL_IDS = GOALS.map((g) => g.id) as [Goal, ...Goal[]];
export const GOAL_LABEL = Object.fromEntries(GOALS.map((g) => [g.id, g.label])) as Record<Goal, string>;

/** When a member usually has time (profile field, Planet filter and compatibility signal). */
export const AVAILABILITY = {
  mornings: "Mornings",
  afternoons: "Afternoons",
  evenings: "Evenings",
  weekends: "Weekends",
} as const;
export type Availability = keyof typeof AVAILABILITY;
export const AVAILABILITY_IDS = Object.keys(AVAILABILITY) as [Availability, ...Availability[]];

export const POST_TYPES = {
  text: { label: "Post", description: "Share a thought or update" },
  question: { label: "Question", description: "Ask the community" },
  photo: { label: "Photos", description: "Up to 10 photos" },
  video: { label: "Video", description: "One video up to 50 MB" },
  teammates: { label: "Find teammates", description: "Looking for people to play with" },
  football_team: { label: "Find a football team", description: "Players or a team to join" },
  event_participants: { label: "Find participants", description: "People to join an activity" },
  community_announcement: { label: "Community announcement", description: "For a community you moderate" },
  club_announcement: { label: "Club announcement", description: "For a club you manage" },
} as const;
export type PostType = keyof typeof POST_TYPES;
export const TEAM_POST_TYPES: PostType[] = ["teammates", "football_team", "event_participants"];

/** Categories on /activities. Each id is an interest (posts.category_id); "other" covers the rest. */
export const ACTIVITY_CATEGORIES = [
  { id: "football", label: "Football" },
  { id: "basketball", label: "Basketball" },
  { id: "gaming", label: "Gaming" },
  { id: "cycling", label: "Cycling" },
  { id: "movies", label: "Cinema" },
  { id: "education", label: "Studying" },
  { id: "outdoors", label: "Walking" },
  { id: "music", label: "Music" },
  { id: "art", label: "Creative projects" },
  { id: "fitness", label: "Fitness" },
] as const;
export const ACTIVITY_SCOPES = ["open", "joined", "hosting"] as const;
export type ActivityScope = (typeof ACTIVITY_SCOPES)[number];
export const ACTIVITY_WHEN = [
  { v: "any", label: "Any time" },
  { v: "today", label: "Today" },
  { v: "week", label: "Next 7 days" },
  { v: "month", label: "Next 30 days" },
] as const;
export type ActivityWhen = (typeof ACTIVITY_WHEN)[number]["v"];

/** Content filters for the feed. "video" is also what the full-screen Videos tab uses. */
export const FEED_KINDS = [
  { v: "all", label: "All" },
  { v: "photo", label: "Photos" },
  { v: "video", label: "Videos" },
  { v: "team", label: "Team searches" },
  { v: "question", label: "Questions" },
  { v: "announcement", label: "Announcements" },
] as const;
export type FeedKind = (typeof FEED_KINDS)[number]["v"];
export const isFeedKind = (v: unknown): v is FeedKind => FEED_KINDS.some((k) => k.v === v);

export const SKILL_LEVELS = {
  any: "Any level",
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
  competitive: "Competitive",
} as const;

export const REPORT_REASONS = {
  spam: "Spam",
  harassment: "Harassment or bullying",
  hate: "Hate speech",
  violence: "Violence or threats",
  sexual_content: "Sexual content",
  child_safety: "Child safety concern",
  self_harm: "Self-harm or suicide",
  scam: "Scam or fraud",
  impersonation: "Impersonation",
  underage: "User may be under 13",
  adult_contacting_minor: "Adult contacting a minor",
  dangerous_link: "Dangerous link",
  misinformation: "False information",
  other: "Something else",
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;

export const CLUB_STATUS = {
  pending: { label: "Pending", tone: "neutral" },
  under_review: { label: "Under review", tone: "info" },
  needs_info: { label: "Information required", tone: "warning" },
  verified: { label: "Verified", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  suspended: { label: "Suspended", tone: "warning" },
} as const;
export type ClubStatus = keyof typeof CLUB_STATUS;

export const ORGANIZATION_TYPES = {
  registered_association: "Registered association (e.V.)",
  company: "Company",
  school: "School or university",
  municipal: "Municipal / public body",
  nonprofit: "Non-profit organisation",
  other: "Other organisation",
} as const;

export const AGE_POLICIES = {
  all_ages: { label: "All ages", description: "Open to members 13+. Voice rooms are off." },
  adults_only: { label: "Adults only (18+)", description: "Only members aged 18 or over." },
  minors_only: { label: "Teens only (13–17)", description: "Only members aged 13 to 17." },
} as const;
export type AgePolicy = keyof typeof AGE_POLICIES;

export const PRIVACY_OPTIONS = {
  friend_requests_from: { everyone: "Everyone", friends_of_friends: "Friends of friends", nobody: "Nobody" },
  profile_visibility: { everyone: "Everyone", friends: "Friends only", only_me: "Only me" },
  posts_visibility: { everyone: "Everyone", friends: "Friends only", only_me: "Only me" },
  clubs_visibility: { everyone: "Everyone your age", friends: "Friends only", only_me: "Only me" },
  events_visibility: { everyone: "Everyone your age", friends: "Friends only", only_me: "Only me" },
  messages_from: { friends: "Friends", nobody: "Nobody" },
} as const;

export const WEEKDAYS = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" } as const;
export type Weekday = keyof typeof WEEKDAYS;

export const UPLOAD_LIMITS = {
  image: 10 * 1024 * 1024,
  video: 50 * 1024 * 1024,
  document: 10 * 1024 * 1024,
  audio: 5 * 1024 * 1024,
};

/** Longest voice message (milliseconds). */
export const VOICE_MAX_MS = 5 * 60 * 1000;

/** Topics for "Report a problem" (Settings → Help). */
export const SUPPORT_CATEGORIES = {
  bug: "Something doesn't work",
  account: "Account or sign-in",
  safety: "Safety concern",
  billing: "Payments and plans",
  club: "Clubs and verification",
  other: "Something else",
} as const;

/** What global search can look for. "all" shows the best few of each kind. */
/** Reactions on messages: a fixed set (also enforced by the database). */
export const MESSAGE_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "🎉"] as const;
export type MessageReaction = (typeof MESSAGE_REACTIONS)[number];
/** Your own text messages can be edited for this long after sending. */
export const MESSAGE_EDIT_MINUTES = 15;
/** Chats you can pin to the top of your list. */
export const MAX_PINNED_CHATS = 5;

export const SEARCH_SCOPES = ["all", "people", "activities", "clubs", "communities", "events", "posts", "videos"] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];
