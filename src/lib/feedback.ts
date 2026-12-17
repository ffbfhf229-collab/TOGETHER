/** Feedback Center: categories, statuses and types shared by browser and server. */
export const FEEDBACK_CATEGORIES = {
  bug: { label: "Bug report", hint: "Something is broken or behaves unexpectedly." },
  feature: { label: "Feature request", hint: "Something you would like TOGETHER to do." },
  ui: { label: "Design and usability", hint: "Something is confusing, hard to read or hard to reach." },
  general: { label: "General feedback", hint: "What you like, what you don't." },
  other: { label: "Something else", hint: "Everything that doesn't fit above." },
} as const;
export type FeedbackCategory = keyof typeof FEEDBACK_CATEGORIES;
export const FEEDBACK_CATEGORY_KEYS = Object.keys(FEEDBACK_CATEGORIES) as [FeedbackCategory, ...FeedbackCategory[]];

export const FEEDBACK_STATUSES = {
  received: { label: "Received", hint: "It's in our list." },
  under_review: { label: "Under review", hint: "The team is looking at it." },
  planned: { label: "Planned", hint: "We want to do this." },
  in_progress: { label: "In progress", hint: "Somebody is working on it." },
  completed: { label: "Completed", hint: "It's done." },
  declined: { label: "Declined", hint: "We won't do this." },
} as const;
export type FeedbackStatus = keyof typeof FEEDBACK_STATUSES;

export const FEEDBACK_SCREENSHOT_MAX_MB = 8;

export type FeedbackEvent = { id: string; kind: "submitted" | "status" | "reply" | "useful" | "moderated" | "restored"; toStatus: FeedbackStatus | null; message: string; createdAt: string };
export type FeedbackItem = {
  id: string;
  category: FeedbackCategory;
  title: string | null;
  description: string;
  status: FeedbackStatus;
  useful: boolean;
  hasScreenshot: boolean;
  createdAt: string;
  updatedAt: string;
  events: FeedbackEvent[];
};
