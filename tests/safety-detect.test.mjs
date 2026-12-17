// Unit tests for src/lib/safety-detect.ts (contact-info and risk detection).
// Run: npm run test:safety   (Node ≥ 22.18 strips the TypeScript types itself)
import { detectContactInfo, assessRisk } from "../src/lib/safety-detect.ts";

let failed = 0;
let passed = 0;
function check(name, ok, detail) {
  if (ok) passed++;
  else {
    failed++;
    console.log(`✗ ${name}${detail ? `\n    ${detail}` : ""}`);
  }
}

// Must be stopped in restricted chats (confidence ≥ 0.75), including bypass attempts.
const CONTACT = [
  ["international phone", "+49 176 1234 5678"],
  ["national phone", "0176-123 45 678"],
  ["US phone", "call me (555) 123-4567"],
  ["00 prefix", "0044 7911 123456"],
  ["spelled English", "zero one seven six one two three four five six seven eight"],
  ["spelled German", "null eins sieben sechs eins zwei drei vier fünf sechs sieben"],
  ["spaced digits", "0 1 7 6 . 1 2 3 . 4 5 6 7"],
  ["look-alike letters", "my number O176 l234567"],
  ["full-width digits", "０１７６１２３４５６７８"],
  ["keycap emoji digits", "0️⃣1️⃣7️⃣6️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣"],
  ["zero-width chars", "0176​1234​5678"],
  ["plain e-mail", "write to cool.kid22@gmail.com"],
  ["at/dot words", "john.doe at gmail dot com"],
  ["bracket at/dot", "john(at)gmail(dot)com"],
  ["spaced @", "john @ gmail . com"],
  ["provider + handle", "my gmail is cool.kid_22"],
  ["snap request", "add me on snap: cool_kid22"],
  ["insta is", "my insta is @cool.kid"],
  ["spaced platform", "text me on w h a t s a p p"],
  ["leet platform", "hit me up on wh4tsapp"],
  ["telegram link", "t.me/coolkid"],
  ["wa.me link", "https://wa.me/491761234567"],
  ["discord tag", "discord coolkid#1234"],
  ["German address", "Musterstraße 12, 10115 Berlin"],
  ["English address", "I live at 221 Baker Street"],
  ["German address words", "Ich wohne in der Hauptstr. 5"],
  ["phone + context", "ruf mich an 01761234567"],
];
for (const [name, text] of CONTACT) {
  const r = detectContactInfo(text);
  check(`contact: ${name}`, r.confidence >= 0.75 && r.explanation.length > 0, `"${text}" → ${r.confidence} ${JSON.stringify(r.findings)}`);
}

// Harmless chat that must pass (confidence < 0.5).
const HARMLESS = [
  "Meet at 18:30 at the main entrance",
  "The tournament is on 12.06.2026",
  "We won 3-1!",
  "Training costs 25 € per month",
  "I scored 1500 points yesterday",
  "Between 1000 and 2000 people came",
  "What's up? Ready for the match?",
  "My favourite insta filter is Clarendon",
  "Add me to the group chat please",
  "see you at court 3 in room 204",
  "Call of Duty tonight?",
  "There are 2 people on the way",
  "It's 10 minutes down the road",
  "I have one dog and two cats",
  "Look at this: it's great",
  "The signal in the gym is weak",
  "Our team has 1 200 000 views on the video",
  "Season 2023/2024 was the best",
  "Text me when you arrive at the club",
  "I was at the game, it ended 2:1",
  "Ticket number 4711 is mine",
  "We meet on Baker street by the park",
];
for (const text of HARMLESS) {
  const r = detectContactInfo(text);
  check(`harmless: ${text}`, r.confidence < 0.5, `→ ${r.confidence} ${JSON.stringify(r.findings)}`);
}

// Bypass attempts are labelled as such, so the explanation can say so.
check("spelled number marked as bypass", detectContactInfo("zero one seven six one two three four five six seven").findings[0]?.bypass === true);
check("explanation names the kind", /phone number/.test(detectContactInfo("+49 176 1234 5678").explanation));

// Risk detection.
const RISKY = [
  ["threat", "I'll kill you after school", "threat"],
  ["threat de", "ich bring dich um", "threat"],
  ["self harm", "just kys", "self_harm_incitement"],
  ["phishing", "send me your password so I can fix it", "phishing"],
  ["phishing de", "schick mir deinen Bestätigungscode", "phishing"],
  ["scam", "buy me google play cards and I'll pay you back", "scam"],
  ["crypto scam", "invest in bitcoin and double your money", "scam"],
  ["impersonation", "Hi, I'm from the TOGETHER support team", "impersonation"],
  ["grooming secret", "don't tell your parents about us", "grooming"],
  ["grooming photos", "send me pics of yourself", "grooming"],
];
for (const [name, text, category] of RISKY) {
  const r = assessRisk(text);
  check(`risk: ${name}`, r.findings[0]?.category === category && r.confidence >= 0.75, `"${text}" → ${JSON.stringify(r)}`);
}
check("grooming combination escalates", assessRisk("are you alone? this is our little secret").confidence >= 0.9);
for (const text of ["I'll find you a good team", "you are dead tired after training?", "our secret training spot is the park", "my password manager is great", "Kill the game tonight!", "I'm from Together City", "send me the pics from the match"]) {
  const r = assessRisk(text);
  check(`risk harmless: ${text}`, r.confidence < 0.75, `→ ${JSON.stringify(r)}`);
}

console.log(`\nsafety-detect: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
