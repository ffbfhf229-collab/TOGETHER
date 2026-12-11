// Checks the e-mail configuration without starting the app.
//
//   npm run mail:test                       → connects and logs in to the provider (sends nothing)
//   npm run mail:test -- you@example.com    → also sends one test e-mail to that address
//
// Reads 04_APP/.env.local. Never prints passwords, links or codes.
import { loadEnv } from "./lib/env.mjs";

loadEnv();
const e = process.env;
const to = process.argv.slice(2).find((a) => a.includes("@"));

const mode = e.MAIL_TRANSPORT === "outbox" ? "outbox" : e.SMTP_HOST ? "smtp" : e.GMAIL_USER && e.GMAIL_APP_PASSWORD ? "gmail" : "outbox";

if (mode === "outbox") {
  console.log(`
E-mail is NOT configured: verification and password e-mails are only saved to data/outbox.

To send through Gmail:
  1. Use (or create) the Gmail account that should send TOGETHER e-mails.
  2. Turn on 2-Step Verification: Google Account → Security → 2-Step Verification.
  3. Create an App Password: Google Account → Security → 2-Step Verification → App passwords
     (or https://myaccount.google.com/apppasswords). Name it "TOGETHER". Google shows 16 letters.
  4. In 04_APP/.env.local set:
       GMAIL_USER=the.sending.address@gmail.com
       GMAIL_APP_PASSWORD=the 16 letters (spaces are fine)
  5. Run this check again: npm run mail:test -- your.own@address
  6. Restart TOGETHER so the app picks up the new settings.
${e.MAIL_TRANSPORT === "outbox" ? "\nNote: MAIL_TRANSPORT=outbox is set, which forces the outbox. Remove it to send real e-mail.\n" : ""}`);
  process.exit(1);
}

const gmail = mode === "gmail";
const host = gmail ? "smtp.gmail.com" : e.SMTP_HOST;
const port = gmail ? 465 : Number(e.SMTP_PORT || 587);
const user = gmail ? e.GMAIL_USER.trim() : e.SMTP_USER || "";
const pass = gmail ? e.GMAIL_APP_PASSWORD.replace(/\s+/g, "") : e.SMTP_PASS || "";
const from = gmail ? e.MAIL_FROM_GMAIL || `TOGETHER <${user}>` : e.MAIL_FROM || "TOGETHER <no-reply@localhost>";

const mask = (a) => a.replace(/^(.{2}).*(@.*)$/, "$1…$2");
console.log(`Mode: ${mode} · ${host}:${port} (${port === 465 ? "TLS" : "STARTTLS"}) · login ${user ? mask(user) : "(none)"}`);
if (gmail && pass.length !== 16) {
  console.log(`Warning: GMAIL_APP_PASSWORD has ${pass.length} characters; Google App Passwords have 16. Your normal Gmail password will not work.`);
}

const nodemailer = (await import("nodemailer")).default;
const t = nodemailer.createTransport({
  host, port, secure: port === 465,
  // Same rule as the app (src/server/env.ts): other ports must upgrade to TLS, except local test servers.
  requireTLS: port !== 465 && e.SMTP_REQUIRE_TLS !== "false" && !["localhost", "127.0.0.1", "::1"].includes(host),
  auth: user ? { user, pass } : undefined,
  connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 20_000,
});

function explain(err) {
  console.error(`\nFailed: code=${err.code ?? "?"} response=${err.responseCode ?? "?"}\n${String(err.message ?? err).slice(0, 300)}`);
  if (err.code === "EAUTH") {
    console.error(`\nThe provider rejected the login.${gmail ? `
  • GMAIL_APP_PASSWORD must be an App Password (16 letters), not your Gmail password.
  • 2-Step Verification must be on for ${mask(user)}, otherwise App Passwords are not offered.
  • If you changed your Google password, old App Passwords stop working: create a new one.` : ""}`);
  } else if (err.code === "ETIMEDOUT" || err.code === "ECONNECTION" || err.code === "ESOCKET") {
    console.error(`\nCould not reach ${host}:${port}. Check the internet connection, a firewall or antivirus blocking port ${port}, or a VPN.`);
  }
  process.exit(1);
}

try {
  await t.verify();
  console.log("Connection and login: OK (the provider accepted the credentials).");
} catch (err) {
  explain(err);
}

if (!to) {
  console.log("Nothing was sent. To send a test e-mail: npm run mail:test -- your.own@address");
  process.exit(0);
}

try {
  const info = await t.sendMail({
    from, to,
    subject: "TOGETHER — test e-mail",
    text: "This is a test e-mail from your TOGETHER installation. If you can read it, verification and password e-mails will arrive too.",
  });
  console.log(`Provider response: ${String(info.response ?? "").slice(0, 120)}`);
  console.log(`Accepted: ${info.accepted.map(String).map(mask).join(", ") || "none"} · Rejected: ${info.rejected.map(String).map(mask).join(", ") || "none"}`);
  console.log(`Message id: ${info.messageId}`);
  if (info.accepted.length) console.log("The provider accepted the e-mail. Check the inbox (and the spam folder) of the address.");
  else process.exit(1);
} catch (err) {
  explain(err);
}
