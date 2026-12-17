/** Member preferences shared by client and server (stored in public.user_preferences). */

export const ACCENTS = [
  { v: "blue", label: "TOGETHER violet", color: "#5a14fb" },
  { v: "violet", label: "Orchid", color: "#9a2bc4" },
  { v: "pink", label: "Pink", color: "#cc2a78" },
  { v: "orange", label: "Orange", color: "#ff6a1a" },
  { v: "green", label: "Green", color: "#147a43" },
  { v: "teal", label: "Teal", color: "#0b7a71" },
] as const;
export type Accent = (typeof ACCENTS)[number]["v"];
export const ACCENT_KEYS = ACCENTS.map((a) => a.v) as [Accent, ...Accent[]];

export const MOTION_PREFS = ["system", "full", "reduced"] as const;
export type MotionPref = (typeof MOTION_PREFS)[number];

/** Liquid-glass transparency: follow the device, always translucent, or solid surfaces. */
export const GLASS_PREFS = ["system", "full", "reduced"] as const;
export type GlassPref = (typeof GLASS_PREFS)[number];

/** Interface density. Compact tightens spacing for mouse and trackpad; touch screens keep comfortable targets. */
export const DENSITY_PREFS = ["comfortable", "compact"] as const;
export type DensityPref = (typeof DENSITY_PREFS)[number];

export const APP_ICONS = [
  { v: "original", label: "Original" },
  { v: "minimal", label: "White ring" },
  { v: "dark", label: "Ink" },
  { v: "light", label: "Paper" },
  { v: "gradient", label: "Deep violet" },
  { v: "planet", label: "Midnight" },
] as const;
export type AppIcon = (typeof APP_ICONS)[number]["v"];
export const APP_ICON_KEYS = APP_ICONS.map((a) => a.v) as [AppIcon, ...AppIcon[]];

/**
 * Notification categories members can switch off. Safety, account and
 * payment notices are always delivered.
 */
export const NOTIFY_PREFS = {
  likes: { label: "Likes", hint: "When someone likes your post.", types: ["like"] },
  comments: { label: "Comments and replies", hint: "Comments on your posts and replies to your comments.", types: ["comment", "reply"] },
  followers: { label: "New followers", hint: "When someone starts following you.", types: ["follow"] },
  friend_requests: { label: "Friend requests and matches", hint: "Requests, accepted requests and Planet matches.", types: ["friend_request", "friend_accepted", "friend_match"] },
  messages: { label: "Messages and calls", hint: "Pop-up alerts for new messages while TOGETHER is in the background, missed calls and group invites.", types: ["call_missed", "group_added"] },
  teams: { label: "Team searches", hint: "Applications to your team posts and answers to yours.", types: ["application", "application_accepted", "application_declined", "participant_left"] },
  clubs: { label: "Club announcements", hint: "Announcements and membership news from your clubs.", types: ["club_announcement", "club_join", "club_request", "club_approved", "club_status"] },
  communities: { label: "Communities", hint: "Join requests, approvals and role changes.", types: ["community_request", "community_approved", "community_role"] },
  events: { label: "Events", hint: "Registrations, changes and cancellations of events.", types: ["event_registration", "event_cancelled", "event_updated", "venue_status"] },
  invites: { label: "Invitations", hint: "When friends invite you to a community, club or event.", types: ["invite"] },
  event_reminders: { label: "Event reminders", hint: "About a day and an hour before events you registered for.", types: ["event_reminder"] },
} as const;
export type NotifyPref = keyof typeof NOTIFY_PREFS;
export const NOTIFY_PREF_KEYS = Object.keys(NOTIFY_PREFS) as NotifyPref[];

/** The preference key that controls a notification type, or null if it can't be switched off. */
export function notifyPrefOf(type: string): NotifyPref | null {
  for (const k of NOTIFY_PREF_KEYS) if ((NOTIFY_PREFS[k].types as readonly string[]).includes(type)) return k;
  return null;
}

export type Preferences = {
  accent: Accent;
  motion: MotionPref;
  glass: GlassPref;
  density: DensityPref;
  appIcon: AppIcon;
  notify: Record<NotifyPref, boolean>;
};

export function normalizePreferences(row?: { accent: string | null; motion: string; glass?: string; density?: string; app_icon: string; notify: Record<string, unknown> } | null): Preferences {
  const notify = Object.fromEntries(NOTIFY_PREF_KEYS.map((k) => [k, row?.notify?.[k] !== false])) as Record<NotifyPref, boolean>;
  return {
    accent: (ACCENT_KEYS as string[]).includes(row?.accent ?? "") ? (row!.accent as Accent) : "blue",
    motion: (MOTION_PREFS as readonly string[]).includes(row?.motion ?? "") ? (row!.motion as MotionPref) : "system",
    glass: (GLASS_PREFS as readonly string[]).includes(row?.glass ?? "") ? (row!.glass as GlassPref) : "system",
    density: (DENSITY_PREFS as readonly string[]).includes(row?.density ?? "") ? (row!.density as DensityPref) : "comfortable",
    appIcon: (APP_ICON_KEYS as string[]).includes(row?.app_icon ?? "") ? (row!.app_icon as AppIcon) : "original",
    notify,
  };
}
