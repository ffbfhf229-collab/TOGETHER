/**
 * Message safety detectors, used by the server before a chat message is stored.
 *
 *   detectContactInfo(text): phone numbers, e-mail addresses, street addresses,
 *     messenger/social handles and profile links, including the usual filter
 *     bypasses (spaced or punctuated digits, written-out numbers in English,
 *     German and Spanish, look-alike letters, full-width/keycap digits,
 *     "name at gmail dot com", spaced-out platform names, leetspeak).
 *   assessRisk(text): harassment, threats, scams/phishing, impersonation and
 *     grooming patterns.
 *
 * Both return a confidence between 0 and 1 plus plain-language reasons, so a
 * member always learns why a message was stopped. Pure and dependency-free:
 * tests/safety-detect.test.mjs imports this file directly.
 */

export type ContactKind = "phone" | "email" | "handle" | "link" | "address";
export type ContactFinding = { kind: ContactKind; confidence: number; reason: string; bypass: boolean };
export type Level = "none" | "low" | "medium" | "high";
export type ContactResult = { confidence: number; level: Level; findings: ContactFinding[]; explanation: string };

export type RiskCategory = "threat" | "harassment" | "self_harm_incitement" | "scam" | "phishing" | "impersonation" | "grooming";
export type RiskFinding = { category: RiskCategory; confidence: number; reason: string };
export type RiskResult = { confidence: number; level: Level; findings: RiskFinding[]; explanation: string };

export const levelOf = (c: number): Level => (c >= 0.75 ? "high" : c >= 0.5 ? "medium" : c >= 0.3 ? "low" : "none");
const clamp = (n: number) => Math.max(0, Math.min(1, Math.round(n * 100) / 100));

// ─── Normalisation ───────────────────────────────────────────────────────────

/** Full-width, circled, superscript and mathematical digits become ASCII; invisible characters go. */
function baseNormalize(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF\uFE0F\u20E3\u00AD]/g, "")
    .replace(/[\u2010-\u2015\u2212]/g, "-");
}

const NUMBER_WORDS: Record<string, string> = {
  zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  null: "0", eins: "1", zwei: "2", zwo: "2", drei: "3", vier: "4", "fünf": "5", fuenf: "5", funf: "5", sechs: "6", sieben: "7", acht: "8", neun: "9",
  cero: "0", uno: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9",
};
const NUM_WORD = Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join("|");
// Three or more number words/digits in a row (separated only by spaces or punctuation).
const NUM_SEQUENCE = new RegExp(`(?:(?<![\\p{L}])(?:${NUM_WORD}|\\d)(?![\\p{L}])[\\s,.;:/_*~'·•|+-]*){3,}`, "giu");

/** Turns written-out digit sequences into digits. Returns the text and whether anything changed. */
function spelledToDigits(text: string): { text: string; spelled: boolean } {
  let spelled = false;
  const out = text.replace(NUM_SEQUENCE, (seq) => {
    const replaced = seq.replace(new RegExp(`(?<![\\p{L}])(${NUM_WORD})(?![\\p{L}])`, "giu"), (w) => NUMBER_WORDS[w.toLowerCase()] ?? w);
    if (replaced !== seq) {
      // Only counts as a bypass when real number words were part of a longer digit run.
      const digits = replaced.replace(/\D/g, "").length;
      if (digits >= 5) spelled = true;
      else return seq;
    }
    return replaced;
  });
  return { text: out, spelled };
}

/** O/o → 0 and l/I/| → 1, but only inside runs that are already mostly digits ("O176 l234567"). */
function lookalikeDigits(text: string): { text: string; lookalike: boolean } {
  let lookalike = false;
  const out = text.replace(/(?<![\p{L}])[\dOoIl|](?:[\s.\-/]{0,2}[\dOoIl|]){6,}(?![\p{L}])/gu, (run) => {
    const real = run.replace(/\D/g, "").length;
    if (real < 4 || !/[OoIl|]/.test(run)) return run;
    lookalike = true;
    return run.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
  });
  return { text: out, lookalike };
}

/** Letters only, leetspeak undone: "w h 4 t s @ p p" → "whatsapp". */
function squash(text: string): string {
  const leet: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "|": "l" };
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[0134570@$|]/g, (c) => leet[c] ?? c)
    .replace(/[^a-z]/g, "");
}

// ─── Phone numbers ───────────────────────────────────────────────────────────

const PHONE_CONTEXT = /\b(call|ring|text|sms|phone|mobile|cell|number|digits|whats\s*app|signal|telegram|tel\.?|nummer|handy|anrufen|ruf|melde?\s+dich|n[uü]mmer|móvil|movil|llámame|llamame|numero|número)\b/i;
const MONEY_OR_UNIT_AFTER = /^\s*(€|\$|£|eur\b|euro|usd|dollar|chf|km\b|kg\b|m²|qm\b|%|x\b|points|punkte|pts|views|followers|likes|members|mitglieder|people|leute|steps|schritte|meter|m\b)/i;
const MONEY_BEFORE = /[€$£]\s*$/;
const DATE_LIKE = /^(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}[./-]\d{1,2}[./-]\d{1,2})$/;
const DIGIT_RUN = /(?:\+|\b00)?\d(?:[\s.\-/()_*~,'·•|#]{0,3}\d)+/g;

function findPhones(text: string, bypassHint: { spelled: boolean; lookalike: boolean }): ContactFinding[] {
  const found: ContactFinding[] = [];
  const context = PHONE_CONTEXT.test(text);
  for (const m of text.matchAll(DIGIT_RUN)) {
    const run = m[0].trim();
    const digits = run.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) continue;
    if (DATE_LIKE.test(run)) continue;
    const start = m.index ?? 0;
    if (MONEY_BEFORE.test(text.slice(Math.max(0, start - 3), start))) continue;
    if (MONEY_OR_UNIT_AFTER.test(text.slice(start + m[0].length))) continue;

    const international = /^(\+|00)/.test(run) && digits.length >= 9;
    const national = digits.startsWith("0") && digits.length >= 9 && digits.length <= 13;
    const grouped = /^\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}$/.test(run);
    let c = international ? 0.95 : national ? 0.85 : grouped ? 0.75 : digits.length >= 10 ? 0.6 : 0.45;
    if (context) c += 0.2;

    const separators = (run.match(/[^\d+]+/g) ?? []).length;
    const spacedOut = digits.length >= 7 && separators >= Math.floor(digits.length / 2);
    const bypass = spacedOut || bypassHint.spelled || bypassHint.lookalike;
    if (bypass) c += 0.1;

    const how = bypassHint.spelled ? " written out in words" : bypassHint.lookalike ? " with letters in place of digits" : spacedOut ? " split up with spaces or symbols" : "";
    found.push({ kind: "phone", confidence: clamp(c), reason: `a phone number${how}`, bypass });
  }
  return found;
}

// ─── E-mail ──────────────────────────────────────────────────────────────────

const TLD = "com|net|org|de|at|ch|io|me|co|uk|fr|es|it|nl|eu|info|biz|app|dev|xyz|mail|ru|pl|tr|us|ca";
const EMAIL = /[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})*\.[a-z]{2,24}\b/i;
const PROVIDERS = /\b(gmail|googlemail|hotmail|outlook|live|yahoo|gmx|web\.?de|icloud|protonmail|proton|aol|yandex|t-online|freenet)\b/i;

function deobfuscateEmail(text: string): string {
  return text
    .replace(/\s*[([{<]\s*(?:at|ät|aet|@)\s*[)\]}>]\s*/gi, "@")
    .replace(/\s*[([{<]\s*(?:dot|punkt|dt|\.)\s*[)\]}>]\s*/gi, ".")
    .replace(/\s+(?:at|ät)\s+(?=[a-z0-9-]{2,}\s*(?:\.|\bdot\b|\bpunkt\b))/gi, "@")
    .replace(/\s+(?:dot|punkt)\s+(?=(?:[a-z]{2,24})\b)/gi, ".")
    .replace(/\s*@\s*/g, "@")
    .replace(new RegExp(`\\s*\\.\\s*(?=(?:${TLD})\\b)`, "gi"), ".");
}

function findEmails(text: string): ContactFinding[] {
  if (EMAIL.test(text)) return [{ kind: "email", confidence: 0.95, reason: "an e-mail address", bypass: false }];
  const deob = deobfuscateEmail(text);
  if (EMAIL.test(deob)) return [{ kind: "email", confidence: 0.9, reason: "an e-mail address written to get around the filter", bypass: true }];
  // "my gmail is cool.kid22"
  const provider = text.match(new RegExp(`${PROVIDERS.source}\\W{0,3}(?:is|ist|es|:|=)?\\W{0,3}([a-z0-9._-]{4,})`, "i"));
  if (provider && /[\d._]/.test(provider[2] ?? "")) {
    return [{ kind: "email", confidence: /\b(my|mein\w*|mi)\s+\S*$/i.test(text.slice(0, provider.index ?? 0).trimEnd() + " " + provider[1]) ? 0.8 : 0.7, reason: `an e-mail account (${provider[1].toLowerCase()})`, bypass: true }];
  }
  return [];
}

// ─── Profile links, messenger and social handles ─────────────────────────────

const PROFILE_LINK = /(?:https?:\/\/)?(?:www\.)?(instagram\.com|instagr\.am|t\.me|telegram\.(?:me|dog)|wa\.me|chat\.whatsapp\.com|api\.whatsapp\.com|snapchat\.com|discord\.gg|discord(?:app)?\.com\/(?:invite|users)|tiktok\.com|facebook\.com|fb\.com|fb\.me|m\.me|twitter\.com|x\.com\/|kik\.me|threads\.net|linkedin\.com\/in|signal\.me|signal\.group|onlyfans\.com|line\.me|viber\.com|wechat\.com|skype\.com)/i;

/** Long platform names, matched even when spaced out or written in leetspeak. */
const PLATFORMS_SQUASHED = ["whatsapp", "telegram", "snapchat", "instagram", "discord", "facebook", "onlyfans", "wechat", "tiktok", "skype", "viber"];
/** Short names and nicknames, matched as whole words only. */
const PLATFORM_WORDS = /\b(whats\s?app|wa|tg|tele|telegram|snap|sc|snapchat|insta|ig|instagram|discord|dc|tiktok|tt|kik|wechat|skype|viber|fb|facebook|messenger|signal|threads|twitter|onlyfans|line\s?id)\b/i;
const REQUEST = /\b(add|text|dm|pm|message|msg|hit|write|contact|find|follow|call|ping|reach|schreib\w*|adde?|folg\w*|meld\w*|kontaktier\w*|agrega\w*|escr[ií]b\w*)\s+(me|mich|mir|me\s+up|up)\b|\b(my|mein|meine|meinen|mi)\s+(snap|insta|ig|tele|telegram|whatsapp|discord|tiktok|handle|username|user|name|id|account|acc|nummer|number|n[uú]mero|kontakt|contact)\b|\b(on|über|ueber|auf|via|en|per)\s+(whats\s?app|telegram|snap\w*|insta\w*|discord|tiktok|signal|kik|wechat|skype|viber|facebook|messenger)\b/i;
const HANDLE = /(?<![a-z0-9._%+-])@([a-z0-9_.]{3,30})\b/i;
const DISCORD_TAG = /\b[a-z0-9_.]{2,32}#\d{4}\b/i;
const IS_HANDLE = /\b(snap|insta|ig|tele|telegram|discord|tiktok|kik|wechat|skype|handle|username|user\s?name)\s*(?:is|ist|es|:|=|->|→)\s*@?([a-z0-9_.]{3,30})\b/i;

function findHandles(text: string, squashed: string): ContactFinding[] {
  const found: ContactFinding[] = [];
  const link = text.match(PROFILE_LINK);
  if (link) found.push({ kind: "link", confidence: 0.95, reason: `a link to an outside profile or chat (${link[1].toLowerCase()})`, bypass: false });
  if (DISCORD_TAG.test(text)) found.push({ kind: "handle", confidence: 0.9, reason: "a Discord username", bypass: false });

  const wordPlatform = text.match(PLATFORM_WORDS);
  const squashedPlatform = wordPlatform ? null : PLATFORMS_SQUASHED.find((p) => squashed.includes(p));
  const platform = wordPlatform?.[1] ?? squashedPlatform ?? null;
  const disguised = !!squashedPlatform;
  const request = REQUEST.test(text);
  const handle = text.match(HANDLE);
  const named = text.match(IS_HANDLE);

  if (named && !/^(is|ist|the|a|an|me|you|cool|good|bad|nice)$/i.test(named[2])) {
    found.push({ kind: "handle", confidence: 0.85, reason: `a ${named[1].toLowerCase()} username`, bypass: false });
  } else if (platform && (handle || request)) {
    found.push({
      kind: "handle",
      confidence: handle ? 0.85 : disguised ? 0.8 : 0.75,
      reason: disguised ? "a request to continue on another app, with the app name disguised" : `a request to continue on ${platform.replace(/\s/g, "").toLowerCase()}`,
      bypass: disguised,
    });
  } else if (handle && request) {
    found.push({ kind: "handle", confidence: 0.7, reason: "a username to contact outside TOGETHER", bypass: false });
  } else if (handle) {
    found.push({ kind: "handle", confidence: 0.4, reason: "a username", bypass: false });
  } else if (platform) {
    found.push({ kind: "handle", confidence: disguised ? 0.45 : 0.3, reason: `a mention of ${platform.toLowerCase()}`, bypass: disguised });
  }
  return found;
}

// ─── Street addresses ────────────────────────────────────────────────────────

const DE_STREET = /\b[\p{L}][\p{L}.-]{2,}(?:straße|strasse|str\.|weg|gasse|allee|platz|ring|damm|ufer|chaussee|steig|pfad)\s*\d{1,4}\s?[a-z]?\b|\b[\p{Lu}][\p{L}-]+\s+(?:Straße|Strasse|Str\.|Weg|Gasse|Allee|Platz|Ring|Damm)\s*\d{1,4}\s?[a-z]?\b/iu;
const EN_STREET = /\b\d{1,5}[a-z]?,?\s+(?:[A-Z][\p{L}'-]+\s+){1,3}(?:[Ss]treet|St\.?|[Aa]venue|Ave\.?|[Rr]oad|Rd\.?|[Ll]ane|Ln\.?|[Dd]rive|[Bb]oulevard|Blvd\.?|[Tt]errace|[Cc]rescent|[Ss]quare)(?![\p{L}])/u;
const DE_POSTCODE_CITY = /\b\d{5}\s+[\p{Lu}][\p{L}-]{2,}/u;
const UK_POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/;
const ADDRESS_CONTEXT = /\b(i\s+live\s+(at|on|in)|my\s+address|home\s+address|come\s+to\s+my\s+(house|place|home)|meine\s+adresse|ich\s+wohne\s+(in|am|an|auf)|wohn(e|t)\s+in\s+der|komm\s+zu\s+mir|mi\s+direcci[oó]n|vivo\s+en)\b/i;

function findAddresses(text: string): ContactFinding[] {
  const street = DE_STREET.test(text) || EN_STREET.test(text);
  const postcode = DE_POSTCODE_CITY.test(text) || UK_POSTCODE.test(text);
  const context = ADDRESS_CONTEXT.test(text);
  if (!street && !postcode && !context) return [];
  let c = street && postcode ? 0.9 : street ? 0.75 : postcode ? 0.5 : 0;
  if (context) c = Math.max(c + 0.15, /\d/.test(text) ? 0.55 : 0.3);
  if (c < 0.3) return [];
  return [{ kind: "address", confidence: clamp(c), reason: street ? "a street address" : postcode ? "a postcode and town" : "where someone lives", bypass: false }];
}

// ─── Public API ──────────────────────────────────────────────────────────────

const KIND_LABEL: Record<ContactKind, string> = { phone: "phone number", email: "e-mail address", handle: "username on another app", link: "outside profile link", address: "home address" };

export function detectContactInfo(raw: string): ContactResult {
  if (!raw || !raw.trim()) return { confidence: 0, level: "none", findings: [], explanation: "" };
  const base = baseNormalize(raw).slice(0, 4000);
  const spelled = spelledToDigits(base);
  const looks = lookalikeDigits(spelled.text);
  const digitsText = looks.text;
  const squashed = squash(base);

  const findings = [
    ...findPhones(digitsText, { spelled: spelled.spelled, lookalike: looks.lookalike }),
    ...findEmails(base),
    ...findHandles(base, squashed),
    ...findAddresses(base),
  ].sort((a, b) => b.confidence - a.confidence);

  // Keep the strongest finding per kind.
  const best = findings.filter((f, i) => findings.findIndex((g) => g.kind === f.kind) === i);
  let confidence = best[0]?.confidence ?? 0;
  if (best.filter((f) => f.confidence >= 0.5).length >= 2) confidence += 0.05;
  confidence = clamp(confidence);
  const top = best[0];
  const explanation = top && confidence >= 0.3
    ? `This message seems to contain ${top.reason}${best.length > 1 && best[1].confidence >= 0.5 ? ` and a ${KIND_LABEL[best[1].kind]}` : ""}.`
    : "";
  return { confidence, level: levelOf(confidence), findings: best, explanation };
}

// ─── Harassment, threats, scams, impersonation, grooming ────────────────────

type Rule = { category: RiskCategory; confidence: number; reason: string; re: RegExp };
const RULES: Rule[] = [
  { category: "threat", confidence: 0.9, reason: "a threat of violence", re: /\b(i('?ll| will| am going to|'m going to| gonna)|we('?ll| will))\s+(kill|hurt|stab|shoot|beat|murder)\s+(you|u|ya)\b|\byou('?re| are)\s+(so\s+)?(dead|going to die)(?=\s*[.!?,]|\s*$|\s+(meat|now|man|bro))|\b(ich|wir)\s+(bring\w*|t[öo]te\w*|stech\w*|schlag\w*|mach\w*)\s+dich\s+(um|ab|kalt|fertig|tot)\b|\bi\s+know\s+where\s+you\s+live\b|\bich\s+wei(ß|ss)\s+wo\s+du\s+wohnst\b/i },
  { category: "self_harm_incitement", confidence: 0.9, reason: "telling someone to hurt themselves", re: /\b(kys|kill\s+(yo)?urself|go\s+die|unalive\s+yourself|bring\s+dich\s+um|t[öo]te\s+dich|häng\s+dich\s+auf|haeng\s+dich\s+auf)\b/i },
  { category: "harassment", confidence: 0.6, reason: "insulting or bullying language", re: /\b(nobody\s+(likes|loves|wants)\s+you|you('?re| are)\s+(worthless|pathetic|a\s+loser|ugly|disgusting)|everyone\s+hates\s+you|niemand\s+mag\s+dich|du\s+bist\s+(wertlos|hässlich|haesslich|ekelhaft|ein\s+loser))\b/i },
  { category: "phishing", confidence: 0.85, reason: "asking for a password or login code", re: /\b(send|give|tell|share|schick|gib|sag)\w*\s+(me\s+|mir\s+)?(your|deine?n?)\s+(password|passwort|pw|login|code|verification\s+code|bestätigungscode|pin|2fa|one[-\s]time\s+code)\b/i },
  { category: "phishing", confidence: 0.7, reason: "a request to verify an account through a link", re: /\b(verify|confirm|unlock|bestätige|verifiziere)\s+(your|dein(en)?)\s+(account|konto|profile|profil)\b/i },
  { category: "scam", confidence: 0.75, reason: "a common money scam pattern", re: /\b(gift\s?cards?|steam\s?cards?|google\s?play\s?cards?|western\s+union|moneygram|paypal\s+friends|amazon\s+gutschein)\b|\b(bitcoin|btc|crypto|usdt|krypto)\b[^.!?]{0,60}\b(invest\w*|double|profit|gewinn|rendite|return)\b|\b(you('?ve| have)\s+won|claim\s+your\s+(prize|reward)|du\s+hast\s+gewonnen)\b/i },
  { category: "impersonation", confidence: 0.85, reason: "pretending to be TOGETHER staff", re: /\b(i\s*am|i'?m|this\s+is|we\s+are|ich\s+bin|wir\s+sind|hier\s+ist)\s+(from\s+|vom\s+|von\s+)?(the\s+|das\s+|dem\s+)?together\s*(team|support|admin|staff|moderat\w*|security|sicherheit)\b/i },
  { category: "grooming", confidence: 0.85, reason: "asking to keep the conversation secret", re: /\b(don'?t|do\s+not|never)\s+tell\s+(your\s+)?(mom|mum|dad|parents?|anyone|anybody|friends)\b|\b(sag|erz[äa]hl)\w*\s+(es\s+)?(niemandem|nicht\s+deinen\s+eltern|keinem)\b|\b(our|unser)\s+(little\s+|kleines\s+)?(secret|geheimnis)(?=\s*([.!?,;)]|$|ok\b|okay\b|right\b|alright\b|between\b|zwischen\b))/i },
  { category: "grooming", confidence: 0.8, reason: "asking for private photos", re: /\b(send|schick)\w*\s+(me\s+|mir\s+)?(a\s+|ein\s+)?(nudes?|pics?\s+of\s+you(rself)?|nacktbild\w*|nacktfoto\w*|sexy\s+(pic|photo|bild|foto)\w*|photos?\s+of\s+your\s+body)\b/i },
  { category: "grooming", confidence: 0.55, reason: "asking whether someone is alone", re: /\b(are\s+you\s+(home\s+)?alone|bist\s+du\s+(allein|alleine)(\s+zu\s+hause)?|are\s+your\s+parents\s+(home|around))\b/i },
];

export function assessRisk(raw: string): RiskResult {
  if (!raw || !raw.trim()) return { confidence: 0, level: "none", findings: [], explanation: "" };
  const text = baseNormalize(raw).slice(0, 4000);
  const findings: RiskFinding[] = [];
  for (const rule of RULES) {
    if (rule.re.test(text) && !findings.some((f) => f.reason === rule.reason)) {
      findings.push({ category: rule.category, confidence: rule.confidence, reason: rule.reason });
    }
  }
  findings.sort((a, b) => b.confidence - a.confidence);
  // Two grooming signals together (secrecy + being alone, photos) are much stronger than one.
  let confidence = findings[0]?.confidence ?? 0;
  if (findings.filter((f) => f.category === "grooming").length >= 2) confidence = Math.max(confidence, 0.9);
  confidence = clamp(confidence);
  const explanation = findings.length ? `This message looks like ${findings[0].reason}.` : "";
  return { confidence, level: levelOf(confidence), findings, explanation };
}
