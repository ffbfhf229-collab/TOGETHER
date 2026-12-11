import "server-only";
import { asSystem, type Tx } from "./db";
import { badRequest } from "./errors";

/**
 * Automatic content checks for every text members publish (posts, comments,
 * messages, bios, names):
 *   • blocked terms (child sexual exploitation, scams) → rejected
 *   • flagged terms (grooming patterns, off-platform contact) → allowed but
 *     queued for moderators with a system report
 *   • dangerous links: javascript:/data: URLs, raw IP addresses, executables,
 *     credentials in URLs, link shorteners, punycode look-alike domains
 *   • new accounts (< 24 h) cannot post links; at most 3 links per text
 *   • minors cannot publish phone numbers or e-mail addresses publicly
 */

type Term = { term: string; action: "block" | "flag"; category: string };
let termCache: { at: number; terms: Term[] } | null = null;

async function loadTerms(): Promise<Term[]> {
  if (termCache && Date.now() - termCache.at < 60_000) return termCache.terms;
  const terms = await asSystem((tx) => tx<Term[]>`select term, action, category from public.moderation_terms`);
  termCache = { at: Date.now(), terms: terms.map((t) => ({ ...t, term: normalize(t.term) })) };
  return termCache.terms;
}
export const invalidateTermCache = () => (termCache = null);

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s" };

function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[013457@$]/g, (c) => LEET[c] ?? c)
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SHORTENERS = new Set([
  "bit.ly", "tinyurl.com", "goo.gl", "t.co", "is.gd", "cutt.ly", "rb.gy", "shorturl.at", "tiny.cc", "ow.ly",
  "buff.ly", "rebrand.ly", "s.id", "v.gd", "t.ly", "shorte.st", "adf.ly", "bl.ink", "lnkd.in", "qr.ae",
]);
const EXECUTABLE = /\.(exe|scr|bat|cmd|msi|apk|jar|vbs|ps1|com|pif|dll|hta|js|reg|iso|dmg)(\?|#|$)/i;
const URL_RE = /\b((?:https?:\/\/|www\.)[^\s<>"']+|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|de|ru|io|app|xyz|top|info|biz|link|click|gg|me|co|tk|ml|ga|cf)(?:\/[^\s<>"']*)?)/gi;
const BAD_SCHEME = /\b(javascript|data|vbscript|file):/i;

export function extractLinks(text: string): string[] {
  return Array.from(text.matchAll(URL_RE), (m) => m[0]);
}

function checkLink(raw: string): string | null {
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return "That link doesn't look valid.";
  }
  const host = u.hostname.toLowerCase();
  if (u.username || u.password) return "Links with login details are not allowed.";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":") || host === "localhost") return "Links to raw IP addresses are not allowed.";
  if (SHORTENERS.has(host.replace(/^www\./, ""))) return "Shortened links are not allowed. Share the full address instead.";
  if (host.split(".").some((part) => part.startsWith("xn--"))) return "This link uses a look-alike domain and was blocked.";
  if (EXECUTABLE.test(u.pathname)) return "Links to downloadable programs are not allowed.";
  return null;
}

export type TextContext = "post" | "comment" | "message" | "bio" | "name" | "application";

export type CheckResult = { flagged: null | { term: string; category: string } };

/**
 * Validates text. Throws a 400 error for content that is not allowed; returns
 * the flagged term (if any) so the caller can queue a moderation report.
 */
export async function checkText(
  text: string,
  opts: { context: TextContext; isMinor?: boolean; accountCreatedAt?: string | Date; field?: string },
): Promise<CheckResult> {
  if (!text) return { flagged: null };
  const field = opts.field ?? "body";
  const fail = (message: string) => badRequest(message, { [field]: message });

  if (BAD_SCHEME.test(text)) throw fail("This text contains a link type that is not allowed.");

  const links = extractLinks(text);
  if (links.length) {
    if (opts.context === "name") throw fail("Links are not allowed here.");
    const ageMs = opts.accountCreatedAt ? Date.now() - new Date(opts.accountCreatedAt).getTime() : Infinity;
    if (ageMs < 24 * 3600_000) throw fail("New accounts can share links after their first day.");
    if (links.length > 3) throw fail("Too many links. Use at most 3.");
    for (const link of links) {
      const problem = checkLink(link);
      if (problem) throw fail(problem);
    }
  }

  if (opts.isMinor && opts.context !== "message") {
    if (/(\+|00)\d[\d\s/-]{7,}\d/.test(text) || /\b0\d{3,4}[\s/-]?\d{5,8}\b/.test(text)) {
      throw fail("For your safety, don't share phone numbers publicly.");
    }
    if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(text)) throw fail("For your safety, don't share e-mail addresses publicly.");
  }

  // Repeated characters / walls of the same word are classic spam.
  if (/(.)\1{24,}/.test(text) || /(\b\w+\b)(\s+\1\b){9,}/i.test(text)) throw fail("This looks like spam.");

  const normalized = ` ${normalize(text)} `;
  const terms = await loadTerms();
  let flagged: CheckResult["flagged"] = null;
  for (const t of terms) {
    if (normalized.includes(` ${t.term} `) || (t.term.includes(" ") && normalized.includes(t.term))) {
      if (t.action === "block") {
        throw fail(t.category === "child_safety" ? "This content is not allowed on TOGETHER." : "This content is not allowed.");
      }
      flagged ??= { term: t.term, category: t.category };
    }
  }
  return { flagged };
}

/** Files an automatic report so moderators review flagged content. */
export async function autoReport(
  tx: Tx,
  target: { type: "post" | "comment" | "message" | "user"; id: string; userId: string },
  flagged: NonNullable<CheckResult["flagged"]>,
) {
  const reason = flagged.category === "child_safety" ? "child_safety" : flagged.category === "scam" ? "scam" : "other";
  await tx`
    insert into public.reports (reporter_id, target_type, target_id, target_user_id, reason, details, priority)
    values (null, ${target.type}, ${target.id}, ${target.userId}, ${reason},
            ${`Automatic flag: matched "${flagged.term}" (${flagged.category})`}, ${reason === "child_safety" ? 0 : 1})`;
}

/** Same text sent many times in a short window → spam. */
export async function checkDuplicateMessage(tx: Tx, userId: string, body: string) {
  if (!body || body.length < 6) return;
  const [row] = await tx<{ n: number }[]>`
    select count(*)::int as n from public.messages
     where sender_id = ${userId} and body = ${body} and created_at > now() - interval '10 minutes'`;
  if (row.n >= 3) throw badRequest("You already sent this message several times. Please don't spam.");
}
