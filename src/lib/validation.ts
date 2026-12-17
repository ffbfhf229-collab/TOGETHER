/**
 * Input validation shared by forms (browser) and the API (server). The server
 * always validates again: browser checks are only for quick feedback.
 */
import { z } from "zod";
import { COUNTRY_CODE_SET, LANGUAGE_CODE_SET } from "./geo";
import { COSMETIC_SLOT_KEYS } from "./shop";
import { FEEDBACK_CATEGORY_KEYS } from "./feedback";
import { REPORT_REASONS, ORGANIZATION_TYPES, AGE_POLICIES, ACTIVITY_TYPES, VENUE_KINDS, GOALS, GOAL_IDS, SKILL_LEVELS, WEEKDAYS, AVAILABILITY_IDS, MESSAGE_REACTIONS, QUESTION_CATEGORY_KEYS } from "./constants";

const RESERVED_NICKNAMES = new Set([
  "admin", "administrator", "root", "support", "help", "security", "staff", "moderator", "mod", "together",
  "official", "system", "null", "undefined", "me", "you", "home", "friends", "clubs", "chats", "profile",
  "settings", "onboarding", "api", "login", "logout", "signup", "signin", "register", "premium", "legal",
  "notifications", "communities", "events", "create", "explore", "search", "verified", "team",
]);

export const nicknameSchema = z
  .string()
  .trim()
  .min(3, "At least 3 characters")
  .max(24, "At most 24 characters")
  .regex(/^[A-Za-z0-9_.]+$/, "Letters, numbers, _ and . only")
  .refine((v) => !/^\.|\.$|\.\./.test(v), "Dots can't be at the start, the end or next to each other")
  .refine((v) => !RESERVED_NICKNAMES.has(v.toLowerCase()), "This nickname is reserved");

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid e-mail address"));

export const passwordSchema = z
  .string()
  .min(8, "At least 8 characters")
  .max(128, "At most 128 characters")
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Use letters and at least one number");

const COMMON_PASSWORDS = new Set(["password1", "12345678a", "qwerty123", "passwort1", "iloveyou1", "abc12345", "password123", "together1"]);

export function ageOn(birthDate: string, on = new Date()): number {
  const [y, m, d] = birthDate.split("-").map(Number);
  let age = on.getUTCFullYear() - y;
  const md = (on.getUTCMonth() + 1) * 100 + on.getUTCDate();
  if (md < m * 100 + d) age--;
  return age;
}

export const birthDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter your date of birth")
  .refine((v) => {
    const d = new Date(v + "T00:00:00Z");
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Enter a valid date")
  .refine((v) => ageOn(v) >= 13, "You must be at least 13 years old to use TOGETHER")
  .refine((v) => ageOn(v) <= 110, "Enter a valid date of birth");

export const signupSchema = z
  .object({
    /** The name shown on the profile ("Alex Kim"); the nickname stays the unique handle. Optional for API clients. */
    displayName: z.string().trim().min(1, "Enter your name").max(40, "At most 40 characters").optional(),
    nickname: nicknameSchema,
    email: emailSchema,
    password: passwordSchema,
    /** Checked when sent (the sign-up form always sends it). */
    passwordConfirm: z.string().max(128).optional(),
    birthDate: birthDateSchema,
    residenceCountry: z.string().refine((c) => COUNTRY_CODE_SET.has(c), "Choose the country you live in"),
    guardianEmail: z.union([emailSchema, z.literal("")]).optional(),
    guardianConfirmed: z.boolean().optional(),
    acceptTerms: z.literal(true, { error: "You need to accept the Terms of Service" }),
    acceptPrivacy: z.literal(true, { error: "You need to accept the Privacy Policy" }),
    marketing: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (COMMON_PASSWORDS.has(v.password.toLowerCase())) {
      ctx.addIssue({ code: "custom", path: ["password"], message: "This password is too common" });
    }
    if (v.password.toLowerCase().includes(v.nickname.toLowerCase())) {
      ctx.addIssue({ code: "custom", path: ["password"], message: "Don't use your nickname in the password" });
    }
    if (v.passwordConfirm !== undefined && v.passwordConfirm !== v.password) {
      ctx.addIssue({ code: "custom", path: ["passwordConfirm"], message: "The passwords don't match" });
    }
    // Whether a parent must consent depends on the consent policy of the
    // member's country; the server checks that in accounts.signup().
  });

export const guardianRequestSchema = z.object({ guardianEmail: emailSchema });
export const guardianDecisionSchema = z.object({ token: z.string().min(20).max(200), decision: z.enum(["grant", "decline"]) });
export const consentPolicyUpdateSchema = z.object({
  jurisdiction: z.string().refine((c) => c === "*" || COUNTRY_CODE_SET.has(c), "Choose a country"),
  minimumAge: z.number().int().min(13).max(21),
  consentAge: z.number().int().min(13).max(21),
  policyVersion: z.string().trim().min(1).max(40),
  legalNote: z.string().trim().max(1000).default(""),
}).refine((v) => v.consentAge >= v.minimumAge, { path: ["consentAge"], message: "Must be at least the minimum age" });

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password").max(128) });

const citySchema = z.string().trim().min(1).max(80).regex(/^[\p{L}\p{M}\s.'’-]+$/u, "Use letters only");
const countrySchema = z.string().refine((c) => COUNTRY_CODE_SET.has(c), "Choose a country");
const languagesSchema = z.array(z.string().refine((c) => LANGUAGE_CODE_SET.has(c), "Unknown language")).max(10);
const interestIdSchema = z.string().regex(/^[a-z][a-z0-9-]{1,31}$/);
const uuid = z.uuid("Invalid id");

const cityIdSchema = z.number().int().positive().max(2_000_000_000);

export const onboardingSchema = z.object({
  city: citySchema.optional(),
  cityId: cityIdSchema.optional(),
  countryCode: countrySchema,
  languages: languagesSchema.min(1, "Pick at least one language"),
  gender: z.enum(["male", "female", "diverse", "unspecified"]).default("unspecified"),
  bio: z.string().trim().max(500).default(""),
  avatarId: uuid.nullable().optional(),
  interests: z.array(interestIdSchema).min(3, "Pick at least 3 interests").max(20),
  goals: z.array(z.enum(GOALS.map((g) => g.id) as [string, ...string[]])).min(1, "Pick at least one goal"),
});

export const availabilitySchema = z.array(z.enum(AVAILABILITY_IDS)).max(AVAILABILITY_IDS.length).transform((xs) => [...new Set(xs)]);

export const profileUpdateSchema = z.object({
  availability: availabilitySchema.optional(),
  nickname: nicknameSchema.optional(),
  displayName: z.string().trim().max(40).nullable().optional(),
  bio: z.string().trim().max(500).optional(),
  city: citySchema.nullable().optional(),
  cityId: cityIdSchema.nullable().optional(),
  countryCode: countrySchema.nullable().optional(),
  languages: languagesSchema.optional(),
  gender: z.enum(["male", "female", "diverse", "unspecified"]).optional(),
  goals: z.array(z.enum(GOALS.map((g) => g.id) as [string, ...string[]])).optional(),
  interests: z.array(interestIdSchema).min(1).max(20).optional(),
  avatarId: uuid.nullable().optional(),
  coverId: uuid.nullable().optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  pinnedPostId: uuid.nullable().optional(),
});

export const privacySchema = z.object({
  invisible: z.boolean().optional(),
  friend_requests_from: z.enum(["everyone", "friends_of_friends", "nobody"]).optional(),
  profile_visibility: z.enum(["everyone", "friends", "only_me"]).optional(),
  posts_visibility: z.enum(["everyone", "friends", "only_me"]).optional(),
  clubs_visibility: z.enum(["everyone", "friends", "only_me"]).optional(),
  events_visibility: z.enum(["everyone", "friends", "only_me"]).optional(),
  messages_from: z.enum(["friends", "nobody"]).optional(),
  show_city: z.boolean().optional(),
  show_age: z.boolean().optional(),
  show_online: z.boolean().optional(),
  email_notifications: z.boolean().optional(),
});

export const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const tagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((t) => t.replace(/^#/, ""))
  .pipe(z.string().regex(/^[\p{L}\p{N}_-]{2,30}$/u, "Tags: 2–30 letters or numbers"));

export const postSchema = z
  .object({
    type: z.enum(["text", "photo", "video", "question", "teammates", "football_team", "event_participants", "community_announcement", "community_post", "club_announcement"]),
    title: z.string().trim().max(120).optional().transform((v) => v || undefined),
    body: z.string().trim().max(3000).default(""),
    /** Team posts: only verified participants may apply (needs a verification provider). */
    requiresVerification: z.boolean().default(false),
    categoryId: interestIdSchema.nullable().optional(),
    /** Questions: what the question is about. Missing means "other". */
    questionCategory: z.enum(QUESTION_CATEGORY_KEYS).optional(),
    tags: z.array(tagSchema).max(10).default([]),
    city: z.string().trim().max(80).optional().transform((v) => v || undefined),
    countryCode: countrySchema.optional(),
    visibility: z.enum(["everyone", "friends", "only_me"]).optional(),
    mediaIds: z.array(uuid).max(10).default([]),
    communityId: uuid.optional(),
    clubId: uuid.optional(),
    activity: z.string().trim().max(60).optional().transform((v) => v || undefined),
    spots: z.number().int().min(1).max(100).optional(),
    ageMin: z.number().int().min(13).max(99).optional(),
    ageMax: z.number().int().min(13).max(99).optional(),
    skillLevel: z.enum(Object.keys(SKILL_LEVELS) as [string, ...string[]]).optional(),
    scheduleText: z.string().trim().max(120).optional().transform((v) => v || undefined),
    eventAt: z.iso.datetime({ offset: true }).optional(),
  })
  .superRefine((v, ctx) => {
    const team = ["teammates", "football_team", "event_participants"].includes(v.type);
    if (team && (!v.title || v.title.length < 3)) ctx.addIssue({ code: "custom", path: ["title"], message: "Add a title (3+ characters)" });
    if (v.title && v.title.length < 3) ctx.addIssue({ code: "custom", path: ["title"], message: "Title: at least 3 characters" });
    if (v.type === "text" && !v.body && !v.title) ctx.addIssue({ code: "custom", path: ["body"], message: "Write something" });
    if (v.type === "question" && (!v.title || v.title.length < 5)) ctx.addIssue({ code: "custom", path: ["title"], message: "Write your question (5+ characters)" });
    if (v.type === "photo" && v.mediaIds.length === 0) ctx.addIssue({ code: "custom", path: ["mediaIds"], message: "Add at least one photo" });
    if (v.type === "video" && v.mediaIds.length !== 1) ctx.addIssue({ code: "custom", path: ["mediaIds"], message: "Add one video" });
    if (v.type === "community_post" && !v.body && !v.title && !v.mediaIds.length) ctx.addIssue({ code: "custom", path: ["body"], message: "Write something" });
    if ((v.type === "community_announcement" || v.type === "community_post") && !v.communityId) ctx.addIssue({ code: "custom", path: ["communityId"], message: "Choose a community" });
    if (v.type === "club_announcement" && !v.clubId) ctx.addIssue({ code: "custom", path: ["clubId"], message: "Choose a club" });
    if (v.ageMin && v.ageMax && v.ageMin > v.ageMax) ctx.addIssue({ code: "custom", path: ["ageMax"], message: "Max age must be at least the min age" });
  });

export const commentSchema = z.object({
  body: z.string().trim().min(1, "Write a comment").max(1000),
  parentId: uuid.nullable().optional(),
});

export const applicationSchema = z.object({ message: z.string().trim().max(500).default("") });

export const supportSchema = z.object({
  category: z.enum(["bug", "account", "safety", "billing", "club", "other"]),
  message: z.string().trim().min(10, "Please describe the problem in a few words (10+ characters).").max(2000),
  page: z.string().trim().max(200).default(""),
});

/** An id from a route. */
export const idSchema = uuid;

/** Feedback Center: the title is optional, the description is what counts. */
export const feedbackSchema = z.object({
  category: z.enum(FEEDBACK_CATEGORY_KEYS, "Choose what your feedback is about."),
  title: z
    .string()
    .trim()
    .max(120, "Keep the title under 120 characters.")
    .refine((v) => v === "" || v.length >= 3, "The title needs at least 3 characters, or leave it empty.")
    .default(""),
  description: z
    .string("Please describe it in a few words (10+ characters).")
    .trim()
    .min(10, "Please describe it in a few words (10+ characters).")
    .max(4000, "Keep the description under 4000 characters.")
    .refine((v) => !/(.)\1{24,}/.test(v), "This looks like spam."),
  page: z.string().trim().max(200).default(""),
});
export type FeedbackInput = z.infer<typeof feedbackSchema>;

/** `price` is what the member was shown: if it changed meanwhile, nothing is bought. */
export const purchaseSchema = z.object({ price: z.number().int().min(0).max(1_000_000) });
export const customizeSchema = z.object({ slot: z.enum(COSMETIC_SLOT_KEYS), itemId: uuid.nullable() });

export const reportSchema = z.object({
  targetType: z.enum(["user", "post", "comment", "message", "club", "community", "event"]),
  targetId: uuid,
  reason: z.enum(Object.keys(REPORT_REASONS) as [string, ...string[]]),
  details: z.string().trim().max(1000).default(""),
});

export const friendSearchSchema = z.object({
  countryCode: countrySchema.optional(),
  city: z.string().trim().max(80).optional().transform((v) => v || undefined),
  distanceKm: z.number().int().min(5).max(500).optional(),
  languages: languagesSchema.optional(),
  ageMin: z.number().int().min(13).max(99).optional(),
  ageMax: z.number().int().min(13).max(99).optional(),
  gender: z.enum(["male", "female", "any"]).default("any"),
  interests: z.array(interestIdSchema).max(20).optional(),
});

const scheduleItem = z.object({
  day: z.enum(Object.keys(WEEKDAYS) as [string, ...string[]]),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  label: z.string().trim().max(60).default(""),
});

const websiteSchema = z
  .string()
  .trim()
  .max(200)
  .refine((v) => /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(v), "Use a full https:// address");

export const clubApplicationSchema = z.object({
  name: z.string().trim().min(3).max(80),
  categoryId: interestIdSchema,
  description: z.string().trim().min(30, "Describe the club (30+ characters)").max(3000),
  logoId: uuid.nullable().optional(),
  coverId: uuid.nullable().optional(),
  city: citySchema.optional(),
  cityId: cityIdSchema.optional(),
  countryCode: countrySchema,
  venueName: z.string().trim().min(2).max(100),
  venueAddress: z.string().trim().min(8, "Enter the full address").max(200),
  schedule: z.array(scheduleItem).max(21).default([]),
  contactEmail: emailSchema,
  contactPhone: z.string().trim().regex(/^\+?[0-9 ()/-]{6,24}$/, "Enter a valid phone number").optional().or(z.literal("")),
  website: websiteSchema.optional().or(z.literal("")),
  organizationName: z.string().trim().min(2).max(120),
  organizationType: z.enum(Object.keys(ORGANIZATION_TYPES) as [string, ...string[]]),
  registrationNumber: z.string().trim().max(60).optional().or(z.literal("")),
  ownerLegalName: z.string().trim().min(3).max(120),
  ownerRole: z.string().trim().min(2).max(80),
  ownerPhone: z.string().trim().regex(/^\+?[0-9 ()/-]{6,24}$/, "Enter a valid phone number"),
  identityDocId: uuid,
  authorizationDocId: uuid,
  existenceProofUrl: websiteSchema.optional().or(z.literal("")),
  existenceDocId: uuid.nullable().optional(),
  confirmAccuracy: z.literal(true, { error: "Please confirm the information is accurate" }),
});

export const clubUpdateSchema = z.object({
  description: z.string().trim().min(30).max(3000).optional(),
  logoId: uuid.nullable().optional(),
  coverId: uuid.nullable().optional(),
  schedule: z.array(scheduleItem).max(21).optional(),
  contactEmail: emailSchema.optional(),
  contactPhone: z.string().trim().regex(/^\+?[0-9 ()/-]{6,24}$/).optional().or(z.literal("")),
  website: websiteSchema.optional().or(z.literal("")),
  venueName: z.string().trim().min(2).max(100).optional(),
  venueAddress: z.string().trim().min(8).max(200).optional(),
  membershipMode: z.enum(["open", "approval"]).optional(),
  membershipInfo: z.string().trim().max(1000).optional(),
  activities: z.array(z.string().trim().min(2).max(40)).max(20).optional(),
});

export const clubJoinSchema = z.object({ message: z.string().trim().max(500).default("") });

export const clubPhotoSchema = z.object({ mediaId: uuid, caption: z.string().trim().max(140).default("") });

export const communitySchedule = z
  .object({
    frequency: z.enum(["weekly", "biweekly", "monthly"]),
    weekday: z.number().int().min(0).max(6),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM"),
  })
  .nullable();

export const communitySchema = z.object({
  name: z.string().trim().min(3).max(60),
  description: z.string().trim().max(1000).default(""),
  rules: z.string().trim().max(2000).default(""),
  categoryId: interestIdSchema.nullable().optional(),
  avatarId: uuid.nullable().optional(),
  visibility: z.enum(["public", "private"]).default("public"),
  agePolicy: z.enum(Object.keys(AGE_POLICIES) as [string, ...string[]]).default("all_ages"),
  ...communityPlaceFields(),
}).superRefine(refineCommunityPlace);

function communityPlaceFields() {
  return {
    activityType: z.enum(Object.keys(ACTIVITY_TYPES) as [string, ...string[]]).default("online"),
    language: z.string().refine((c) => LANGUAGE_CODE_SET.has(c), "Unknown language").nullable().optional(),
    countryCode: countrySchema.nullable().optional(),
    cityId: z.number().int().positive().max(2_000_000_000).nullable().optional(),
    schedule: communitySchedule.optional(),
    postPolicy: z.enum(["members", "moderators"]).default("members"),
  };
}

function refineCommunityPlace(v: { activityType?: string; cityId?: number | null; countryCode?: string | null; agePolicy?: string }, ctx: z.RefinementCtx) {
  if (v.activityType === "online" && v.cityId) ctx.addIssue({ code: "custom", path: ["cityId"], message: "Online communities don't have a city" });
  if (v.activityType && v.activityType !== "online") {
    if (!v.countryCode) ctx.addIssue({ code: "custom", path: ["countryCode"], message: "Choose a country" });
    if (!v.cityId) ctx.addIssue({ code: "custom", path: ["cityId"], message: "Choose the city from the list" });
  }
  if (v.activityType === "offline" && v.agePolicy === "all_ages") {
    ctx.addIssue({ code: "custom", path: ["agePolicy"], message: "Offline communities are either 18+ or for teens: minors and adults don't meet in person together" });
  }
}

export const channelSchema = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => v.replace(/\s+/g, "-"))
    .pipe(z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/, "Lowercase letters, numbers and dashes")),
  kind: z.enum(["text", "voice", "announcements"]).default("text"),
  topic: z.string().trim().max(200).default(""),
});

/** A meeting link for an online event: https only, no login details in it. */
export const meetingUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === "https:" && !!u.hostname && !u.username && !u.password;
    } catch {
      return false;
    }
  }, "Enter the full https:// link to join");

export const eventSchema = z
  .object({
    clubId: uuid.optional(),
    communityId: uuid.optional(),
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().max(3000).default(""),
    categoryId: interestIdSchema.nullable().optional(),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }).optional(),
    venueName: z.string().trim().min(2).max(100),
    useClubVenue: z.boolean().default(true),
    address: z.string().trim().max(200).optional(),
    city: z.string().trim().min(1).max(80),
    maxParticipants: z.number().int().min(1).max(100000).optional(),
    coverId: uuid.nullable().optional(),
    rules: z.string().trim().max(2000).default(""),
    agePolicy: z.enum(Object.keys(AGE_POLICIES) as [string, ...string[]]).default("all_ages"),
    online: z.boolean().default(false),
    /** In person and online at the same time (needs both a venue and a link). */
    hybrid: z.boolean().default(false),
    onlineUrl: meetingUrlSchema.optional(),
    /** Only verified participants may register (needs a verification provider). */
    requiresVerification: z.boolean().default(false),
    venueKind: z.enum(Object.keys(VENUE_KINDS) as [string, ...string[]]).optional(),
    cityId: z.number().int().positive().max(2_000_000_000).optional(),
    countryCode: countrySchema.optional(),
    /** For offline teen events: the verified adult who supervises. */
    supervisorId: uuid.optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.clubId && !v.communityId) ctx.addIssue({ code: "custom", path: ["clubId"], message: "Choose a club or community" });
    if (v.online && v.hybrid) ctx.addIssue({ code: "custom", path: ["hybrid"], message: "Choose online or hybrid" });
    if ((v.online || v.hybrid) && !v.onlineUrl) ctx.addIssue({ code: "custom", path: ["onlineUrl"], message: "Add the link people use to join" });
    if (new Date(v.startsAt).getTime() < Date.now() - 60_000) ctx.addIssue({ code: "custom", path: ["startsAt"], message: "The start must be in the future" });
    if (v.endsAt && new Date(v.endsAt) <= new Date(v.startsAt)) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "The end must be after the start" });
  });

export const messageSchema = z
  .object({
    body: z.string().trim().max(2000).default(""),
    mediaId: uuid.optional(),
    sharedPostId: uuid.optional(),
    replyToId: uuid.optional(),
  })
  .refine((v) => v.body.length > 0 || v.mediaId || v.sharedPostId, { message: "Write a message", path: ["body"] });

export const messageEditSchema = z.object({ body: z.string().trim().min(1, "Write a message").max(2000) });
export const reactionSchema = z.object({ emoji: z.enum(MESSAGE_REACTIONS, "Pick one of the reactions") });

export const groupChatSchema = z.object({
  title: z.string().trim().min(1).max(80),
  memberIds: z.array(uuid).min(1).max(49),
});

export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema });
export const resetPasswordSchema = z.object({ token: z.string().min(20, "This link is incomplete. Open it again from the e-mail or ask for a new one.").max(200), password: passwordSchema });
export const deleteAccountSchema = z.object({ password: z.string().min(1).max(128), confirm: z.literal("DELETE") });

export type SignupInput = z.infer<typeof signupSchema>;
export type PostInput = z.infer<typeof postSchema>;
export type FriendSearchInput = z.infer<typeof friendSearchSchema>;

/** Planet: real-time friend matching filters. */
export const planetFiltersSchema = z.object({
  ageMin: z.number().int().min(13).max(99).optional(),
  ageMax: z.number().int().min(13).max(99).optional(),
  gender: z.enum(["any", "female", "male", "diverse"]).default("any"),
  languages: languagesSchema.max(5).optional(),
  interests: z.array(interestIdSchema).max(10).optional(),
  countryCode: countrySchema.optional(),
  availability: availabilitySchema.optional(),
  goals: z.array(z.enum(GOAL_IDS)).max(GOAL_IDS.length).transform((xs) => [...new Set(xs)]).optional(),
});
export type PlanetFiltersInput = z.infer<typeof planetFiltersSchema>;
