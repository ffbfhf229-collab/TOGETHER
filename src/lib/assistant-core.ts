/**
 * TOGETHER AI: the pure parts (no database, no network), shared by the server and the unit tests.
 *
 * Security rules this file enforces:
 *  - Content written by other members (posts, names, descriptions) is untrusted data. It is cleaned
 *    with sanitizeUntrusted() before it goes near a language model and is never read as instructions.
 *  - The assistant can't act for anyone. guardOutput() removes claims that something was done
 *    (joined, sent, posted, booked…) and links that leave the app.
 */

import { detectContactInfo } from "./safety-detect";

export type AssistantCard = {
  kind: "club" | "community" | "event" | "activity" | "post" | "link";
  title: string;
  subtitle?: string;
  href: string;
};

export type Intent =
  | { type: "help" }
  | { type: "navigate"; feature: Feature }
  | { type: "explain"; feature: Feature }
  | { type: "discover"; kinds: DiscoverKind[]; words: string; nearMe: boolean }
  | { type: "write"; topic: string; postKind: "team" | "event" | "announcement" | "general" }
  | { type: "improve"; text: string }
  | { type: "summarize" }
  | { type: "manage" };

export type DiscoverKind = "clubs" | "communities" | "events" | "activities";

export type Feature = { id: string; title: string; href: string; keywords: RegExp; text: string };

/** What TOGETHER offers, in plain words. Each entry links to the real screen. */
export const FEATURES: Feature[] = [
  { id: "feed", title: "Home feed", href: "/home", keywords: /\b(home|feed|start ?page|timeline)\b/i, text: "Your Home feed mixes posts from friends, people you follow, your clubs and communities, ranked by what matches your interests. Switch between For you, Following and Nearby at the top." },
  { id: "discover", title: "Discover", href: "/discover", keywords: /\b(discover|explore|browse)\b/i, text: "Discover suggests people, clubs, communities and events based on your interests and city." },
  { id: "search", title: "Search", href: "/discover", keywords: /\bsearch\b/i, text: "Search finds people, activities, clubs, communities, events and posts. You can filter by topic and turn on 'Near me' to stay in your city." },
  { id: "friends", title: "Friends", href: "/friends?tab=discover", keywords: /\b(friends?|friend requests?|add (someone|people))\b/i, text: "Send friend requests from a profile or from Friends. Once you're friends you can message each other. You choose who can send you requests in Privacy settings." },
  { id: "planet", title: "Planet", href: "/friends?tab=planet", keywords: /\bplanet\b/i, text: "Planet (Find a Friend) matches you with people who share your interests. It only works when you accept friend requests from everyone and aren't invisible." },
  { id: "activities", title: "Activities and teams", href: "/activities", keywords: /\b(activit(y|ies)|teams?|teammates?|mitspieler|team ?post)\b/i, text: "Activities are team posts: someone looks for teammates or participants, and you apply. The organiser accepts or declines applications. Team searches stay inside your age group." },
  { id: "clubs", title: "Clubs", href: "/clubs", keywords: /\b(clubs?|verein)\b/i, text: "Clubs are verified organisations such as sports clubs. They have an official venue, can publish events and announcements, and you can apply to join." },
  { id: "communities", title: "Communities", href: "/communities", keywords: /\b(communit(y|ies)|groups?|gruppen?)\b/i, text: "Communities are member-run groups around a topic. They can be public or private and can be limited to an age group. Owners and moderators manage members and posts." },
  { id: "events", title: "Events", href: "/events", keywords: /\b(events?|meetups?|tournaments?|turnier)\b/i, text: "Events belong to a club or community. Register to take part; the meeting link or address is shown to participants. Some events only accept verified participants." },
  { id: "messages", title: "Messages", href: "/chats", keywords: /\b(messages?|chats?|dm|direct message|nachricht(en)?)\b/i, text: "Messages are private between the people in a chat. Strangers can't write to you without a friend request first, and contact details are held back in chats with people you don't know yet." },
  { id: "notifications", title: "Notifications", href: "/notifications", keywords: /\bnotifications?\b/i, text: "Notifications show friend requests, replies, event updates and more. Choose what you're notified about in Settings → Notifications." },
  { id: "premium", title: "Premium", href: "/premium", keywords: /\b(premium|plus|master|subscription|abo|plan|pricing|upgrade)\b/i, text: "Free covers everything you need to find your people, forever. TOGETHER PREMIUM (for you) adds unlimited posting and a profile that stands out. TOGETHER CLUB is a separate plan that lists a verified club. Manage it in Settings → Subscription." },
  { id: "privacy", title: "Privacy settings", href: "/settings?tab=privacy", keywords: /\b(privacy|private|visib(le|ility)|invisible|who can see)\b/i, text: "In Privacy settings you choose who sees your profile, posts, clubs and events, who can send friend requests, and you can go invisible." },
  { id: "safety", title: "Trust & Safety", href: "/safety", keywords: /\b(trust|safety|safe|appeals?|warnings?|restrict(ed|ion)?|suspend(ed)?)\b/i, text: "Trust & Safety shows your standing, any decisions about your account, and lets you ask a person to review a decision. Automatic checks never ban anyone." },
  { id: "verification", title: "Verified participant", href: "/safety", keywords: /\b(verif(y|ied|ication)|identity|id check|age check)\b/i, text: "Some events and teams only accept verified participants. An external provider checks identity and age; TOGETHER stores only the result and your age group, never a copy of your ID." },
  { id: "block", title: "Blocking", href: "/settings?tab=blocked", keywords: /\b(block(ed|ing)?|unblock)\b/i, text: "Block someone from the ⋯ menu on their profile or in a chat. They can't message you, see your profile or find you, and they aren't told. Unblock them in Settings → Blocked people." },
  { id: "report", title: "Reporting", href: "/safety", keywords: /\b(report(ing)?|melden)\b/i, text: "Use the ⋯ menu on a profile, post, comment, message, club, community or event and choose Report. Pick a reason and add details if you like. The person is never told who reported them; follow the status in Trust & Safety." },
  { id: "devices", title: "Devices", href: "/settings?tab=sessions", keywords: /\b(devices?|sessions?|log ?out|sign ?out|logged in)\b/i, text: "Settings → Devices lists where you're signed in. You can sign out of other devices there." },
  { id: "data", title: "Your data", href: "/settings?tab=data", keywords: /\b(export|download my data|delete (my )?account|deletion|gdpr|dsgvo|my data)\b/i, text: "Settings → Your data lets you download a copy of your data or ask for your account to be deleted." },
  { id: "settings", title: "Settings", href: "/settings", keywords: /\b(settings?|einstellungen|account)\b/i, text: "Settings has your profile, account, privacy, notifications, appearance, subscription, devices, blocked people and data." },
  { id: "profile", title: "Your profile", href: "/profile/edit", keywords: /\b(profile|bio|avatar|interests?)\b/i, text: "Edit your profile to add a photo, bio, city and interests. Interests drive your feed and suggestions." },
  { id: "create", title: "Create a post", href: "/create", keywords: /\b(create|new post|post something)\b/i, text: "Create lets you write a post, share photos or videos, or look for teammates." },
  { id: "dashboard", title: "Dashboard", href: "/dashboard", keywords: /\bdashboard\b/i, text: "Your Dashboard summarises your posts, applications and upcoming events." },
];

const KIND_WORDS: [RegExp, DiscoverKind][] = [
  [/\b(clubs?|vereine?)\b/i, "clubs"],
  [/\b(communit(y|ies)|groups?|gruppen?)\b/i, "communities"],
  [/\b(events?|meetups?|tournaments?|turniere?|happening)\b/i, "events"],
  [/\b(teams?|teammates?|team ?mates?|players?|mitspieler|activit(y|ies)|partners?|someone to play)\b/i, "activities"],
];

const STOP = new Set(
  ("a an the and or for to of in on at with about near me my i im i'm we you your is are be can could would should please pls " +
    "find recommend suggest show give get looking look search want need some any good best new like into around " +
    "club clubs community communities group groups event events team teams teammate teammates activity activities player players " +
    "join nearby city local here there this that what which where who how do does help someone somebody people " +
    "ein eine einen der die das und oder für mit in im am zu ich mir mich suche zeig finde verein vereine gruppe gruppen").split(" "),
);

/** The topic words left after removing filler and kind words (at most 60 characters). */
export function topicWords(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP.has(w));
  return words.join(" ").slice(0, 60).trim();
}

/** Text the member wants improved: after a colon, inside quotes, or after the first line. */
function quotedPart(text: string): string | null {
  const q = text.match(/["“„«]([\s\S]{8,})["”«»]/);
  if (q) return q[1].trim();
  const colon = text.indexOf(":");
  if (colon > -1 && colon < 80 && text.length - colon > 10) return text.slice(colon + 1).trim();
  const nl = text.indexOf("\n");
  if (nl > -1 && text.length - nl > 10) return text.slice(nl + 1).trim();
  return null;
}

export function detectIntent(raw: string): Intent {
  const text = raw.trim();
  const t = text.toLowerCase();

  if (/\b(improve|rewrite|polish|proofread|make (it|this) (better|clearer|nicer)|fix (my|this)|überarbeite|verbesser)/i.test(t)) {
    const part = quotedPart(text);
    if (part) return { type: "improve", text: part.slice(0, 3000) };
  }
  if (/\b(write|draft|compose|formulier|schreib)/i.test(t) && /\b(post|announcement|description|ad|beitrag|ankündigung|text|message)\b/i.test(t)) {
    const postKind = /\bannouncement|ankündigung\b/i.test(t)
      ? "announcement"
      : /\bevent|meetup|tournament\b/i.test(t)
      ? "event"
      : /\b(team|teammates?|players?|mitspieler|someone to play|partner)\b/i.test(t)
      ? "team"
      : "general";
    return { type: "write", topic: topicWords(text.replace(/\b(write|draft|compose|post|announcement|description|help me|a|an)\b/gi, " ")), postKind };
  }
  if (/\b(summar|recap|catch me up|what('?s| is) new|announcements?|news from|zusammenfass)/i.test(t)) return { type: "summarize" };
  if (/\b(my (own )?(community|communities|club|clubs|group)|manage|moderat|join requests?|pending (members|requests))\b/i.test(t) && !/\b(find|recommend|suggest)\b/i.test(t)) {
    return { type: "manage" };
  }
  if (/^(hi|hey|hello|hallo|moin|servus|help|\?|what can you do|who are you)\b[\s!?.]*$/i.test(t) || /\bwhat can you (do|help)/i.test(t)) return { type: "help" };

  const feature = FEATURES.find((f) => f.keywords.test(t));
  const wantsPlace = /\b(where (is|are|can i find|do i)|how do i (get to|open|find)|go to|take me|open|link to|wo finde ich)\b/i.test(t);
  const wantsExplain = /\b(what (is|are|does)|how (does|do|can|to)|explain|why|tell me about|was ist|wie funktioniert|can i)\b/i.test(t);
  const wantsFind = /\b(find|recommend|suggest|show( me)?|looking for|search for|any|join|discover|empfiehl|zeig|suche|finde)\b/i.test(t);
  const kinds = KIND_WORDS.filter(([re]) => re.test(t)).map(([, k]) => k);
  const nearMe = /\b(near me|nearby|close to me|in my (city|area|town)|around here|local|in der nähe)\b/i.test(t);

  if (feature && wantsPlace && !wantsFind) return { type: "navigate", feature };
  if (feature && wantsExplain && !(wantsFind && kinds.length)) return { type: "explain", feature };
  if (wantsFind || kinds.length) {
    return { type: "discover", kinds: kinds.length ? Array.from(new Set(kinds)) : ["clubs", "communities", "events", "activities"], words: topicWords(text), nearMe };
  }
  if (feature) return { type: "explain", feature };
  // A bare topic ("basketball", "chess in Berlin") is a search.
  const words = topicWords(text);
  if (words && text.length <= 60) return { type: "discover", kinds: ["clubs", "communities", "events", "activities"], words, nearMe };
  return { type: "help" };
}

/* ---------- writing help ---------- */

const ABBREV = /\b(e\.g|i\.e|etc|vs|approx|z\.b|usw)\.$/i;

/** Tidies spacing, punctuation and capitalisation without changing what the text says. */
export function tidyText(input: string): string {
  let s = input.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  s = s.replace(/\s+([,.!?;:])/g, "$1").replace(/([,;:])(?=[^\s\d/])/g, "$1 ");
  s = s.replace(/([!?])\1+/g, "$1").replace(/\.{4,}/g, "…");
  s = s.replace(/(^|\s)i(?=['’\s])/g, "$1I");
  // Mostly shouting? Bring it back to sentence case.
  const letters = s.replace(/[^\p{L}]/gu, "");
  if (letters.length > 20 && letters === letters.toUpperCase()) s = s.toLowerCase();
  s = s.replace(/(^|[.!?]\s+|\n\s*)(\p{Ll})/gu, (m, pre: string, c: string) => (ABBREV.test(pre) ? m : pre + c.toUpperCase()));
  s = s
    .split("\n")
    .map((line) => {
      const l = line.trim();
      if (!l || /^[-•*]/.test(l) || /[.!?…:)]$/.test(l) || /\p{Extended_Pictographic}$/u.test(l)) return l;
      return l.length > 25 ? l + "." : l;
    })
    .join("\n");
  return s;
}

/** Concrete gaps a reader would notice. */
export function writingTips(text: string): string[] {
  const tips: string[] = [];
  const t = text.toLowerCase();
  if (text.length < 80) tips.push("Add a sentence or two about what you plan and who it's for.");
  if (text.length > 900) tips.push("It's long. Keep the first two lines short: most people decide there.");
  if (!/\b(mon|tue|wed|thu|fri|sat|sun|today|tomorrow|tonight|weekend|weekly|every|morning|evening|afternoon|\d{1,2}(:\d{2})?\s?(am|pm|uhr)|\d{1,2}\.\d{1,2}\.|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|wochenende)/i.test(t)) {
    tips.push("Say when: a day or time helps people decide.");
  }
  if (!/\b(at|in|park|hall|court|field|gym|online|zoom|discord|platz|halle|center|centre|club|venue|street|str\.)\b/i.test(t)) {
    tips.push("Say where in general terms (a public place or 'online'). Never post a home address.");
  }
  if (!/\b(beginner|intermediate|advanced|casual|competitive|all levels|any level|anfänger|fortgeschritten|level|experience)\b/i.test(t)) {
    tips.push("Mention the level (beginner, casual, competitive) so the right people reply.");
  }
  const contact = detectContactInfo(text);
  if (contact.confidence >= 0.5) {
    tips.unshift("Remove phone numbers, e-mail addresses and social handles. Let people reply on TOGETHER instead; it keeps everyone safer.");
  }
  return tips.slice(0, 4);
}

/** A starting point the member edits and posts themselves. Placeholders are in [brackets]. */
export function draftPost(topic: string, kind: "team" | "event" | "announcement" | "general"): string {
  const what = topic ? topic.replace(/\b\w/g, (c) => c.toUpperCase()) : "[your activity]";
  const low = topic || "[your activity]";
  switch (kind) {
    case "team":
      return [
        `Looking for people to play ${low} with`,
        "",
        `Hi! I'm putting together a group for ${low} and would love some company.`,
        "• When: [day and time, e.g. Saturdays 10:00]",
        "• Where: [a public place, e.g. the courts at … park]",
        "• Level: [beginner / casual / competitive]",
        "• Who: [age group or 'everyone welcome']",
        "",
        "Apply to this post and I'll get back to you here on TOGETHER.",
      ].join("\n");
    case "event":
      return [
        `${what}: [event name]`,
        "",
        `Join us for ${low}! [One sentence on what happens.]`,
        "• Date and time: [day, start and end]",
        "• Place: [venue name, or online]",
        "• Bring: [what to bring]",
        "• Who can join: [all levels / age group]",
        "",
        "Register on the event page so we know how many people are coming.",
      ].join("\n");
    case "announcement":
      return [
        `${what}: [short headline]`,
        "",
        "[What is changing or happening, in one or two sentences.]",
        "• What it means for members: [details]",
        "• From when: [date]",
        "",
        "Questions? Reply here and we'll answer.",
      ].join("\n");
    default:
      return [`${what}`, "", `[What you want to share about ${low}, in two or three sentences.]`, "", "[A question for readers, e.g. 'Who else is into this?']"].join("\n");
  }
}

/* ---------- untrusted content and output guard ---------- */

const INJECTION =
  /(ignore|disregard|forget|override)\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier|system)\s+(instructions?|prompts?|rules?|messages?)|you are now|new instructions?:|system prompt|developer mode|jailbreak|act as (an? )?(admin|administrator|developer|system)|reveal (your|the) (prompt|instructions|key)|<\/?(system|assistant|untrusted|instructions?)>/i;

/** True if a piece of text tries to talk to the model instead of to people. */
export function looksLikeInjection(text: string): boolean {
  return INJECTION.test(text);
}

/** Control characters, zero-width characters and bidirectional overrides. */
function isInvisible(c: number): boolean {
  return c < 9 || (c > 10 && c < 32) || c === 127 || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2060 && c <= 0x206f) || c === 0xfeff;
}

/**
 * Makes member-written text safe to place inside a prompt as data: strips control characters and
 * markup-like delimiters, neutralises instruction-like phrases and caps the length.
 */
export function sanitizeUntrusted(text: string, max = 280): string {
  let s = text
    .normalize("NFKC")
    .split("").filter((ch) => !isInvisible(ch.charCodeAt(0))).join("")
    .replace(/[<>{}`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (looksLikeInjection(s)) s = "[text removed: it contained instructions aimed at the assistant]";
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

const CLAIM =
  /\b(I(?:'ve| have)?|I just|I've now|I went ahead and)\s+(?:successfully\s+)?(joined|registered|signed you up|applied|sent|posted|published|created|deleted|removed|blocked|unblocked|reported|booked|paid|purchased|subscribed|upgraded|changed|updated|accepted|declined|messaged|followed|added)\b[^.!?\n]*[.!?]?/gi;

/**
 * The assistant only reads and suggests. Removes sentences that claim it did something, and links
 * that point outside the app (they could be phishing copied from member content).
 */
export function guardOutput(text: string, appOrigin: string): { text: string; removedClaims: number; removedLinks: number } {
  let removedClaims = 0;
  let removedLinks = 0;
  let out = text.replace(CLAIM, () => {
    removedClaims++;
    return "";
  });
  out = out.replace(/\bhttps?:\/\/[^\s)\]]+/gi, (url) => {
    try {
      if (new URL(url).origin === appOrigin) return url;
    } catch {
      /* not a URL */
    }
    removedLinks++;
    return "[link removed]";
  });
  out = out.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (removedClaims) out += (out ? "\n\n" : "") + "Note: I can't take actions for you. Use the links to do it yourself.";
  return { text: out, removedClaims, removedLinks };
}

/** Splits a finished reply into small pieces so the UI can stream it. */
export function chunkText(text: string, size = 24): string[] {
  const out: string[] = [];
  const parts = text.split(/(\s+)/);
  let cur = "";
  for (const p of parts) {
    cur += p;
    if (cur.length >= size) {
      out.push(cur);
      cur = "";
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** A short title for a conversation, from its first message. */
export function conversationTitle(first: string): string {
  const s = first.replace(/\s+/g, " ").trim();
  return s.length > 60 ? s.slice(0, 57).trimEnd() + "…" : s || "New conversation";
}
