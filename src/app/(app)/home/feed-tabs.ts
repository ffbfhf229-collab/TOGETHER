// The feed's list tabs. Plain module (no "use client"), so the server page can
// validate ?tab= and the client components can share the same list.
export const LIST_TABS = ["foryou", "following", "nearby", "trending"] as const;
export type ListTab = (typeof LIST_TABS)[number];
export type FeedTab = ListTab | "videos";
export const isListTab = (v: unknown): v is ListTab => LIST_TABS.includes(v as ListTab);
