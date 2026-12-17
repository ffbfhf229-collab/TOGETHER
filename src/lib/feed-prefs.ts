/** What a member wants in For you. Stored in public.user_preferences.feed, read by src/server/ranking.ts. */

export const FEED_SHOW = {
  posts: { label: "Text and photo posts", hint: "Everyday posts with words and pictures." },
  videos: { label: "Videos", hint: "Video posts. They start muted." },
  questions: { label: "Questions & answers", hint: "Questions people ask the community." },
  teammates: { label: "Looking for teammates", hint: "Team, football and activity searches." },
  friendship: { label: "Friendship posts", hint: "From people who are here to find friends." },
  communities: { label: "Clubs and communities", hint: "Posts and announcements from clubs and communities." },
  gaming: { label: "Gaming content", hint: "Gaming, esports and board games." },
} as const;
export type FeedShowKey = keyof typeof FEED_SHOW;
export const FEED_SHOW_KEYS = Object.keys(FEED_SHOW) as [FeedShowKey, ...FeedShowKey[]];

/** Interests that count as gaming content. */
export const GAMING_INTERESTS = ["gaming", "esports", "board-games"];
export const MAX_FEED_GAMES = 10;
export const MAX_FEED_LANGUAGES = 10;

export type FeedPrefs = {
  /** Posts by people who speak these come first. Empty: no preference. */
  languages: string[];
  /** Favourite games: posts that mention them come first. */
  games: string[];
  /** Kinds of posts in For you. Everything is on until switched off. */
  show: Record<FeedShowKey, boolean>;
};

export function normalizeFeedPrefs(raw: unknown): FeedPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof FeedPrefs, unknown>>;
  const strings = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max) : []);
  const show = (r.show && typeof r.show === "object" ? r.show : {}) as Record<string, unknown>;
  return {
    languages: strings(r.languages, MAX_FEED_LANGUAGES),
    games: strings(r.games, MAX_FEED_GAMES),
    show: Object.fromEntries(FEED_SHOW_KEYS.map((k) => [k, show[k] !== false])) as FeedPrefs["show"],
  };
}
