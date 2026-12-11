import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "./env";
import { APP_NAME } from "@/lib/constants";
import { ApiError } from "./errors";

export type Mail = {
  to: string;
  subject: string;
  heading: string;
  lines: string[];
  /** The main button. */
  action?: { label: string; url: string };
  /** A one-time code shown large, for people who prefer typing it. */
  code?: { label: string; value: string };
  /** Small print under the button/code (expiry, "if this wasn't you"). */
  note?: string;
  footer?: string;
};

export type MailResult = { delivered: boolean; mode: "smtp" | "gmail" | "outbox"; messageId?: string };

/** Thrown when the mail provider refused or could not be reached. The message is safe to show. */
export class MailError extends ApiError {
  constructor(message: string) {
    super(503, "mail_failed", message);
  }
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function supportLine() {
  const contact = env.smtp.replyTo;
  return contact
    ? `Questions? Reply to this e-mail or write to ${contact}.`
    : `Questions? Open ${env.appUrl}/settings?tab=help in the app.`;
}

/** Plain, table-based HTML that renders in Gmail, Outlook and Apple Mail (inline styles only). */
function render(m: Mail) {
  const text = [
    m.heading,
    "",
    ...m.lines,
    "",
    m.action ? `${m.action.label}: ${m.action.url}` : "",
    m.code ? `${m.code.label}: ${m.code.value}` : "",
    m.note ?? "",
    "",
    supportLine(),
    m.footer ?? `— ${APP_NAME}`,
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n");

  const button = m.action
    ? `<tr><td style="padding:8px 0 4px">
         <a href="${escape(m.action.url)}" style="display:block;text-align:center;background:#5b7cff;background-image:linear-gradient(135deg,#4f8bff,#8b5cf6);color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;letter-spacing:0.06em;padding:16px 24px;border-radius:14px">${escape(m.action.label)}</a>
       </td></tr>`
    : "";
  const code = m.code
    ? `<tr><td style="padding:22px 0 4px">
         <p style="margin:0 0 8px;font-size:13px;color:#5b6475;text-align:center">${escape(m.code.label)}</p>
         <p style="margin:0;text-align:center;font-family:'SF Mono',Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:0.32em;color:#0b0d12;background:#f1f3f9;border-radius:14px;padding:16px 8px 16px 18px">${escape(m.code.value)}</p>
       </td></tr>`
    : "";
  const link = m.action
    ? `<tr><td style="padding:14px 0 0"><p style="margin:0;font-size:12px;line-height:1.5;color:#8a92a3">If the button doesn't work, paste this link into your browser:<br><span style="word-break:break-all;color:#5b6475">${escape(m.action.url)}</span></p></td></tr>`
    : "";

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(m.subject)}</title></head>
<body style="margin:0;padding:0;background:#eef0f5;font-family:Inter,'Segoe UI',Helvetica,Arial,sans-serif;color:#0b0d12;-webkit-font-smoothing:antialiased">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f5"><tr><td align="center" style="padding:32px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;border-radius:22px;overflow:hidden;background:#ffffff;box-shadow:0 1px 3px rgba(11,13,18,0.08)">
  <tr><td style="background:#0b0d12;background-image:radial-gradient(120% 160% at 0% 0%,#3b2a7a 0%,rgba(59,42,122,0) 55%),radial-gradient(120% 160% at 100% 0%,#173a7a 0%,rgba(23,58,122,0) 55%);padding:26px 32px">
    <span style="font-size:17px;font-weight:800;letter-spacing:-0.01em;color:#ffffff">${APP_NAME}</span><span style="font-size:17px;font-weight:800;color:#7aa2ff">.</span>
  </td></tr>
  <tr><td style="padding:32px 32px 8px">
    <h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;letter-spacing:-0.01em;color:#0b0d12">${escape(m.heading)}</h1>
    ${m.lines.map((l) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#3b4252">${escape(l)}</p>`).join("")}
  </td></tr>
  <tr><td style="padding:4px 32px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${button}${code}${link}</table></td></tr>
  ${m.note ? `<tr><td style="padding:18px 32px 0"><p style="margin:0;font-size:13px;line-height:1.55;color:#5b6475">${escape(m.note)}</p></td></tr>` : ""}
  <tr><td style="padding:26px 32px 30px"><p style="margin:0;padding-top:18px;border-top:1px solid #e6e9f0;font-size:12px;line-height:1.55;color:#8a92a3">${escape(supportLine())}<br>${escape(m.footer ?? `You received this e-mail because of your ${APP_NAME} account.`)}</p></td></tr>
</table>
</td></tr></table></body></html>`;
  return { text, html };
}

// Addresses that can never receive mail (RFC 2606 / 6761): never hand them to a real provider.
const RESERVED = /@(?:[^@]+\.)?(?:test|example|invalid|localhost)$|@example\.(?:com|net|org)$/i;

let transporter: import("nodemailer").Transporter | null = null;
let transporterKey = "";

async function smtpTransport() {
  const key = `${env.smtp.mode}|${env.smtp.host}|${env.smtp.port}|${env.smtp.user}`;
  if (!transporter || key !== transporterKey) {
    const nodemailer = await import("nodemailer");
    transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      requireTLS: env.smtp.requireTLS,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    transporterKey = key;
  }
  return transporter;
}

async function toOutbox(m: Mail, html: string) {
  await fs.mkdir(env.outboxDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safeTo = m.to.replace(/[^a-z0-9@._-]/gi, "_");
  const file = `${stamp}_${safeTo}.html`;
  await fs.writeFile(path.join(env.outboxDir, file), html);
  // Never log links or codes: they are credentials. The file itself is the "delivery".
  console.log(`[mail] not sent (e-mail is not configured): "${m.subject}" saved to data/outbox/${file}`);
}

/**
 * Sends an e-mail through SMTP or Gmail when configured and returns only after
 * the provider accepted it. Without a provider the message is saved in
 * DATA_DIR/outbox (local installs and tests) and `delivered` is false.
 * Throws MailError when the provider refuses or cannot be reached.
 */
export async function sendMail(m: Mail): Promise<MailResult> {
  const { text, html } = render(m);
  const mode = env.smtp.mode;
  if (mode === "outbox" || RESERVED.test(m.to)) {
    await toOutbox(m, html);
    return { delivered: false, mode: "outbox" };
  }
  try {
    const t = await smtpTransport();
    const info = await t.sendMail({ from: env.smtp.from, to: m.to, subject: m.subject, text, html, ...(env.smtp.replyTo ? { replyTo: env.smtp.replyTo } : {}) });
    if (!info.accepted?.length) throw new Error(`rejected by the provider: ${String(info.response ?? "").slice(0, 120)}`);
    console.log(`[mail] sent via ${mode}: "${m.subject}" (id ${info.messageId})`);
    return { delivered: true, mode, messageId: info.messageId };
  } catch (e) {
    const err = e as { code?: string; responseCode?: number; message?: string };
    // Log the provider's reason (no credentials are in it), show the member a calm message.
    console.error(`[mail] ${mode} failed: "${m.subject}" code=${err.code ?? "?"} response=${err.responseCode ?? "?"} ${String(err.message ?? "").slice(0, 200)}`);
    if (err.code === "EAUTH") console.error("[mail] The provider rejected the login. For Gmail, GMAIL_APP_PASSWORD must be an App Password (Google Account → Security → 2-Step Verification → App passwords), not your normal password.");
    throw new MailError("We couldn't send the e-mail right now. Please try again in a few minutes.");
  }
}

/** Whether e-mails actually leave this server (false: they are saved to the outbox). */
export const mailConfigured = () => env.smtp.mode !== "outbox";
