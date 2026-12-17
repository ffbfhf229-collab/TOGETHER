/** Shapes returned by the API (shared by server and browser). */
import type { Equipped } from "./shop";
import type { Plan, PostType, ClubStatus, AgePolicy, Availability, Goal, QuestionCategory } from "./constants";

export type Interest = { id: string; name: string; icon: string; color: string };

export type MediaItem = { id: string; kind: "image" | "video" | "audio" | "document"; url: string; width: number | null; height: number | null; mime: string; durationMs?: number | null };

export type UserMini = {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  plan: Plan;
  role?: "user" | "moderator" | "admin";
};

export type Me = {
  id: string;
  email: string;
  nickname: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: "user" | "moderator" | "admin";
  plan: Plan;
  status: "active" | "suspended" | "banned" | "deleted";
  suspendedUntil: string | null;
  isMinor: boolean;
  age: number;
  needsGuardian: boolean;
  emailVerified: boolean;
  onboarded: boolean;
};

export type GuardianConsent = { status: "pending" | "declined" | "granted"; guardianEmail: string; requestedAt: string };

/** Why the recommendation engine picked a post for "For you". */
export type RecommendationReason = {
  kind: "promoted" | "friend" | "club" | "community" | "following" | "similar" | "interest" | "creator" | "nearby" | "popular" | "language" | "discover";
  detail: string | null;
};

export type Post = {
  recommendation?: RecommendationReason;
  id: string;
  type: PostType;
  title: string | null;
  body: string;
  tags: string[];
  city: string | null;
  createdAt: string;
  status: "active" | "closed" | "removed";
  visibility: "everyone" | "friends" | "only_me";
  promoted: boolean;
  author: UserMini;
  category: Interest | null;
  community: { id: string; slug: string; name: string } | null;
  club: { id: string; slug: string; name: string; logoUrl: string | null } | null;
  media: MediaItem[];
  counts: { likes: number; comments: number; saves: number; shares: number; applications: number; accepted: number };
  team: {
    activity: string | null;
    spots: number | null;
    ageMin: number | null;
    ageMax: number | null;
    skillLevel: string | null;
    scheduleText: string | null;
    eventAt: string | null;
  } | null;
  viewer: {
    isAuthor: boolean;
    liked: boolean;
    saved: boolean;
    followingAuthor: boolean;
    application: "pending" | "accepted" | "declined" | "withdrawn" | null;
    applicationId: string | null;
    canApply: boolean;
  };
  conversationId: string | null;
  /** Questions only: the subject, and the answer the asker accepted. */
  question?: { category: QuestionCategory; acceptedCommentId: string | null } | null;
};

export type Comment = {
  id: string;
  postId: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  author: UserMini;
  canDelete: boolean;
  likes?: number;
  liked?: boolean;
};

export type Application = {
  id: string;
  status: "pending" | "accepted" | "declined" | "withdrawn";
  message: string;
  createdAt: string;
  applicant: UserMini & { age: number | null; city: string | null };
};

export type Relation = {
  isMe: boolean;
  isFriend: boolean;
  following: boolean;
  followsMe: boolean;
  request: { id: string; direction: "outgoing" | "incoming" } | null;
  blockedByMe: boolean;
  canRequest: boolean;
  canMessage: boolean;
  sameAgeGroup: boolean;
};

export type Profile = {
  id: string;
  nickname: string;
  /** Optional name shown above the @nickname. */
  displayName: string | null;
  avatarUrl: string | null;
  coverUrl: string | null;
  accent: string | null;
  bio: string;
  city: string | null;
  countryCode: string | null;
  languages: string[];
  goals: string[];
  interests: Interest[];
  age: number | null;
  plan: Plan;
  role: "user" | "moderator" | "admin";
  joinedAt: string;
  restricted: boolean;
  /** Which profile sections the viewer may see (Settings → Privacy). */
  sections: { clubs: boolean; events: boolean };
  pinnedPostId: string | null;
  counts: { posts: number; friends: number; followers: number; following: number };
  /** Shop cosmetics this member shows on their profile. */
  equipped: Equipped;
  relation: Relation;
  online: boolean | null;
};

/** A person in global search results (only what their privacy settings allow). */
export type SearchPerson = {
  id: string;
  nickname: string;
  displayName: string | null;
  avatarUrl: string | null;
  bio: string;
  city: string | null;
  sharedInterests: number;
  mutualFriends: number;
  isFriend: boolean;
  following: boolean;
};

/** A suggested person, with the real reason they were suggested. */
export type SuggestedPerson = SearchPerson & { reason: string };

/** The discovery areas next to the feed (each may be empty). */
export type Discover = {
  people: SuggestedPerson[];
  clubs: ClubSummary[];
  events: EventItem[];
  discussions: Post[];
  /** The member's own city, used for events near them (null if not set). */
  city: string | null;
};

export type SearchResults = {
  people: SearchPerson[];
  /** Open, upcoming activities (team posts): the Activities page's "Discover" list. */
  activities: Post[];
  communities: CommunitySummary[];
  posts: Post[];
  videos: Post[];
  clubs: ClubSummary[];
  events: EventItem[];
  interests: Interest[];
  /** The topic filter in use, if any. */
  interest: Interest | null;
  /** The member's own city when "Near me" is on (null if they have none). */
  city: string | null;
  /** People are not searchable until a guardian has confirmed the account. */
  peopleHidden: boolean;
};

export type FriendCard = {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  age: number | null;
  city: string | null;
  countryCode: string | null;
  bio: string;
  interests: Interest[];
  sharedInterests: string[];
  languages: string[];
  distance: string | null;
  plan: Plan;
};

export type ClubSummary = {
  id: string;
  slug: string;
  name: string;
  category: Interest | null;
  city: string;
  countryCode: string;
  logoUrl: string | null;
  coverUrl: string | null;
  description: string;
  memberCount: number;
  status: ClubStatus;
  planActive: boolean;
  myRole: "owner" | "manager" | "member" | null;
  /** "pending" while a membership request waits for the club's approval. */
  myStatus: "active" | "pending" | null;
  membershipMode: "open" | "approval";
};

export type ScheduleItem = { day: string; start: string; end: string; label: string };

export type ClubPhoto = { id: string; url: string; caption: string; createdAt: string };

export type ClubDetail = ClubSummary & {
  venueName: string;
  venueAddress: string | null;
  schedule: ScheduleItem[];
  membershipInfo: string;
  activities: string[];
  contactEmail: string;
  contactPhone: string | null;
  website: string | null;
  organizationName: string;
  organizationType: string;
  verifiedAt: string | null;
  statusReason: string | null;
  owner: UserMini | null;
  verification: { status: string; decisionReason: string | null; createdAt: string } | null;
};

export type EventItem = {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string | null;
  venueName: string;
  address: string | null;
  addressNote: string | null;
  city: string;
  /** Takes place online; the venue fields then just say "Online". */
  online: boolean;
  /** The meeting link: only for registered participants and organisers. */
  onlineUrl: string | null;
  /** Takes place at a venue and online. */
  hybrid?: boolean;
  /** The kind of public venue (park, café, sports facility, …). */
  venueKind?: string | null;
  coverUrl: string | null;
  maxParticipants: number | null;
  participantCount: number;
  rules: string;
  agePolicy: AgePolicy;
  /** Only verified participants may register. */
  requiresVerification?: boolean;
  status: "scheduled" | "cancelled" | "removed";
  category: Interest | null;
  club: { id: string; slug: string; name: string; logoUrl: string | null } | null;
  community: { id: string; slug: string; name: string } | null;
  viewer: { registered: boolean; saved: boolean; canManage: boolean; canRegister: boolean; reason: string | null; upcoming: boolean };
};

export type CommunitySummary = {
  id: string;
  slug: string;
  name: string;
  description: string;
  avatarUrl: string | null;
  category: Interest | null;
  visibility: "public" | "private";
  agePolicy: AgePolicy;
  memberCount: number;
  status: "active" | "suspended";
  myRole: "owner" | "moderator" | "member" | null;
  myStatus: "active" | "pending" | "banned" | null;
  /** online: no place at all; offline/hybrid: meets in person, verified members only. */
  activityType?: "online" | "offline" | "hybrid";
  language?: string | null;
  countryCode?: string | null;
  city?: string | null;
  cityId?: number | null;
  schedule?: { frequency: "weekly" | "biweekly" | "monthly"; weekday: number; time: string } | null;
  postPolicy?: "members" | "moderators";
};

export type Channel = { id: string; name: string; kind: "text" | "voice" | "announcements"; topic: string; conversationId: string | null; unread: number; voiceCount: number };

export type ConversationItem = {
  id: string;
  kind: "direct" | "group" | "channel" | "intro";
  /** Intro chats from Planet close when the match is declined or expires. */
  closed: boolean;
  title: string;
  avatarUrl: string | null;
  other: UserMini | null;
  memberCount: number;
  lastMessage: { body: string; kind: string; senderNickname: string | null; createdAt: string } | null;
  unread: number;
  muted: boolean;
  blocked: boolean;
  /** Pinned chats sort first (at most MAX_PINNED_CHATS). */
  pinned: boolean;
  /** Archived chats live in their own list until unarchived. */
  archived: boolean;
};

export type MessageReactionGroup = { emoji: string; count: number; userIds: string[] };

export type Message = {
  id: string;
  conversationId: string;
  kind: "text" | "image" | "audio" | "post" | "system" | "call";
  body: string;
  createdAt: string;
  status: "visible" | "deleted" | "removed";
  sender: UserMini | null;
  media: MediaItem | null;
  sharedPost: { id: string; title: string | null; body: string; authorNickname: string; thumbUrl: string | null } | null;
  /** The message this one answers; `gone` when it was deleted or isn't shown to you. */
  replyTo: { id: string; senderNickname: string | null; body: string; kind: Message["kind"]; gone: boolean } | null;
  reactions: MessageReactionGroup[];
  editedAt: string | null;
};

export type NotificationItem = {
  id: string;
  type: string;
  actor: UserMini | null;
  entityType: string | null;
  entityId: string | null;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
};

export type Page<T> = { items: T[]; nextCursor: string | null };

// ─── Planet (real-time friend matching) ─────────────────────────────────────
export type PlanetFilters = {
  ageMin: number;
  ageMax: number;
  gender: "any" | "female" | "male" | "diverse";
  languages: string[];
  interests: string[];
  countryCode: string | null;
  /** Only meet people who are usually free at one of these times (empty = any time). */
  availability: Availability[];
  /** Only meet people who share one of these goals on TOGETHER (empty = any). */
  goals: Goal[];
};

/** Why two members were matched (each is a real overlap in their profiles). */
export type MatchReason = "interests" | "language" | "availability" | "country" | "age";

export type PlanetMatch = {
  id: string;
  /** 0–100, computed on the server from shared interests, languages, availability, country and age. */
  compatibility: number | null;
  matchReasons: MatchReason[];
  status: "open" | "friends" | "declined" | "expired";
  myDecision: "pending" | "accepted" | "declined";
  theirDecision: "pending" | "accepted" | "declined";
  conversationId: string | null;
  createdAt: string;
  expiresAt: string;
  sharedInterests: Interest[];
  other: {
    id: string;
    nickname: string;
    displayName: string | null;
    avatarUrl: string | null;
    age: number | null;
    countryCode: string | null;
    bio: string;
    languages: string[];
    interests: Interest[];
    availability: Availability[];
    goals: Goal[];
    plan: Plan;
  };
};

export type PlanetState = {
  status: "idle" | "searching" | "matched" | "expired" | "stopped";
  filters: PlanetFilters | null;
  startedAt: string | null;
  expiresAt: string | null;
  /** Other members of your age group searching right now (aggregate only). */
  searchingNow: number;
  match: PlanetMatch | null;
};
