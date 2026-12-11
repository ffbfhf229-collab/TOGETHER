#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// Start command for a hosted deployment (Render: see render.yaml and
// DEPLOY_RENDER.md; any host that runs `npm run start:render` works the same).
//
//   1. checks the configuration and stops with a clear message instead of
//      starting half-configured (missing secrets, temporary upload storage,
//      live Stripe keys, a pooled database connection…)
//   2. applies pending database migrations on the external PostgreSQL server
//   3. checks the app's own least-privilege connection and Row Level Security,
//      and that the upload bucket accepts a write, read and delete
//   4. starts Next.js in this same process on $PORT
//
// --check stops after step 3 (checks a configuration without serving).
//
// Unlike the local launcher (scripts/start.mjs) it never generates secrets,
// never writes .env files and never starts a database: every value comes from
// the host's environment variables. Secrets are never printed.
// ─────────────────────────────────────────────────────────────────────────────
import path from "node:path";
import { pathToFileURL } from "node:url";
import { APP_DIR, APP_ROLE, appDatabaseUrl } from "./lib/env.mjs";
import { migrate, checkAppConnection } from "./lib/database.mjs";
import { S3Storage, s3ConfigFromEnv } from "../src/server/s3.mjs";
import releaseUrl from "./lib/release-url.cjs";

const env = process.env;
const started = Date.now();
const out = (mark, msg) => console.log(`[deploy] ${mark} ${msg}`);
const ok = (msg) => out("✓", msg);
const warn = (msg) => out("!", msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stop(title, lines = []) {
  out("✗", title);
  for (const l of lines) console.log(`           ${l}`);
  console.log("[deploy]   See DEPLOY_RENDER.md → Troubleshooting.");
  process.exit(1);
}

// ── 1 · Configuration ───────────────────────────────────────────────────────
env.NODE_ENV = "production";
env.NEXT_TELEMETRY_DISABLED = "1";
if (!env.APP_URL && env.RENDER_EXTERNAL_URL) env.APP_URL = env.RENDER_EXTERNAL_URL;
const onRender = env.RENDER === "true";

const problems = [];
const warnings = [];

let appUrl = null;
try {
  appUrl = new URL(releaseUrl.validateAppUrl(env.APP_URL));
  env.APP_URL = appUrl.origin;
} catch {
  problems.push("APP_URL must be an actual public HTTPS origin, without credentials, path, query or fragment. Local and placeholder addresses are refused.");
}

if (env.DATABASE_MODE !== "external") problems.push("DATABASE_MODE must be external (the bundled database only runs on a local install).");
let adminHost = "";
try {
  const u = new URL(env.DATABASE_ADMIN_URL || "");
  adminHost = u.hostname;
  if (["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) || /\.(localhost|local|test|invalid)$/.test(u.hostname)) problems.push("DATABASE_ADMIN_URL must point to a public persistent PostgreSQL service, not a local database.");
  if (env.DATABASE_SSL_VERIFY === "false" || !["require", "verify-full"].includes(u.searchParams.get("sslmode"))) problems.push("DATABASE_ADMIN_URL requires verified TLS: use sslmode=require or verify-full and do not disable DATABASE_SSL_VERIFY.");
  if (!/^postgres(ql)?:$/.test(u.protocol)) problems.push("DATABASE_ADMIN_URL must start with postgresql://");
  if (/-pooler\./i.test(u.hostname)) {
    problems.push("DATABASE_ADMIN_URL points to a connection pooler (\"-pooler\" in the host). Live updates need a direct connection: in Neon, switch \"Connection pooling\" off and copy the string again.");
  }
} catch {
  problems.push("DATABASE_ADMIN_URL is not set or not a valid postgresql:// connection string.");
}
if (!env.DB_APP_PASSWORD || env.DB_APP_PASSWORD.length < 16) problems.push("DB_APP_PASSWORD must be set (16+ characters; Render generates one).");
if (env.DATABASE_URL) {
  try {
    const appDb = new URL(env.DATABASE_URL);
    if (decodeURIComponent(appDb.username) !== APP_ROLE) {
      problems.push(`DATABASE_URL must connect as ${APP_ROLE} (Row Level Security does not apply to the database owner). Remove DATABASE_URL: it is derived from DATABASE_ADMIN_URL.`);
    }
    if (appDb.hostname !== adminHost || !["require", "verify-full"].includes(appDb.searchParams.get("sslmode"))) problems.push("DATABASE_URL must use the same public host and verified TLS as DATABASE_ADMIN_URL; preferably leave it unset so it is derived safely.");
  } catch {
    problems.push("DATABASE_URL is not a valid connection string. Remove it: it is derived from DATABASE_ADMIN_URL.");
  }
}

if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) problems.push("SESSION_SECRET must be set (32+ characters; Render generates one).");
const docKey = (env.DOCUMENT_ENCRYPTION_KEY || "").trim();
const docKeyOk = /^[0-9a-f]{64}$/i.test(docKey) || (/^[A-Za-z0-9+/_-]{43}=?$/.test(docKey) && Buffer.from(docKey, "base64").length === 32);
if (!docKeyOk) problems.push("DOCUMENT_ENCRYPTION_KEY must be 64 hex characters or 32 bytes in base64. Copy the existing key securely when migrating documents; never replace it for existing data.");

// Uploads: the server's disk is temporary on Render (wiped on every deploy and restart).
if ((env.STORAGE_DRIVER || "local") === "s3") {
  const missing = [
    ["S3_ENDPOINT", env.S3_ENDPOINT || env.AWS_ENDPOINT_URL_S3],
    ["S3_BUCKET", env.S3_BUCKET],
    ["S3_ACCESS_KEY_ID", env.S3_ACCESS_KEY_ID || env.AWS_ACCESS_KEY_ID],
    ["S3_SECRET_ACCESS_KEY", env.S3_SECRET_ACCESS_KEY || env.AWS_SECRET_ACCESS_KEY],
  ].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) problems.push(`STORAGE_DRIVER=s3 needs ${missing.join(", ")}.`);
  try { releaseUrl.validateAppUrl(env.S3_ENDPOINT || env.AWS_ENDPOINT_URL_S3); }
  catch { problems.push("S3_ENDPOINT must be a public HTTPS origin; local upload storage is not allowed on the public host."); }
} else if (env.STORAGE_DRIVER && env.STORAGE_DRIVER !== "local") {
  problems.push("STORAGE_DRIVER must be s3 or local.");
} else {
  problems.push("Uploads need persistent storage: set STORAGE_DRIVER=s3 and the S3_* values (DEPLOY_RENDER.md → Storage). The server's own disk is wiped on every deploy and restart.");
}

// E-mail
const mailMode = env.MAIL_TRANSPORT === "outbox" ? "outbox" : env.SMTP_HOST ? "smtp" : env.GMAIL_USER && env.GMAIL_APP_PASSWORD ? "gmail" : "outbox";
if (mailMode === "outbox") {
  problems.push("E-mail delivery is required for public registration: set SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/MAIL_FROM. The local outbox is not a public mail service.");
} else if (onRender && (mailMode === "gmail" || ["25", "465", "587"].includes(String(env.SMTP_PORT || "587")))) {
  problems.push(`E-mail uses a port Render Free blocks. Use a provider that accepts port 2525 (e.g. Brevo: SMTP_PORT=2525).`);
}
if (mailMode === "smtp") {
  if (!env.SMTP_USER || !env.SMTP_PASS || !env.MAIL_FROM || /@(localhost|[^> ]+\.(test|invalid|example))\b/.test(env.MAIL_FROM)) problems.push("SMTP_USER, SMTP_PASS and an approved public MAIL_FROM sender are required.");
  if (["localhost", "127.0.0.1", "::1"].includes(env.SMTP_HOST) || !env.SMTP_HOST.includes(".")) problems.push("SMTP_HOST must be a public mail provider.");
  if (env.SMTP_REQUIRE_TLS === "false") problems.push("SMTP_REQUIRE_TLS must not be disabled on the public host.");
}

// Payments
const stripeKey = env.STRIPE_SECRET_KEY || "";
if (/^(sk|rk)_live_/.test(stripeKey) && env.STRIPE_ALLOW_LIVE !== "1") {
  problems.push("STRIPE_SECRET_KEY is a LIVE key. This deployment is set up for test mode: use sk_test_… (or set STRIPE_ALLOW_LIVE=1 deliberately once you are ready to take real payments).");
}
const prices = ["STRIPE_PRICE_PLUS", "STRIPE_PRICE_MASTER", "STRIPE_PRICE_CLUB"];
if (stripeKey && prices.every((k) => env[k])) {
  if (!env.STRIPE_WEBHOOK_SECRET) warnings.push("STRIPE_WEBHOOK_SECRET is empty: payments are not confirmed automatically and /api/stripe/webhook answers 503.");
} else if (stripeKey || prices.some((k) => env[k])) {
  warnings.push(`Stripe is only partly configured (needs STRIPE_SECRET_KEY and ${prices.join(", ")}): paid plans show as unavailable.`);
}

if (!env.OPERATOR_NAME || !env.OPERATOR_ADDRESS || !env.OPERATOR_EMAIL) {
  warnings.push("OPERATOR_NAME / OPERATOR_ADDRESS / OPERATOR_EMAIL are empty: the legal notice and privacy policy show placeholders.");
}

for (const w of warnings) warn(w);
if (problems.length) stop("The configuration has problems; the app was not started:", problems.map((p) => "• " + p));
ok(`Configuration checked · ${env.APP_URL} · Stripe ${!stripeKey ? "off" : /_live_/.test(stripeKey) ? "LIVE" : "test mode"} · e-mail ${mailMode} · uploads ${env.STORAGE_DRIVER || "local"}`);
// Safe offline preflight: validate environment fields without contacting providers.
if (process.argv.includes("--config-check")) process.exit(0);

// ── 2 · Migrations ──────────────────────────────────────────────────────────
const TRANSIENT = /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|CONNECT_TIMEOUT|CONNECTION_CLOSED|57P03|53300|terminating connection/i;
async function withRetry(what, fn, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const text = `${e?.code ?? ""} ${e?.message ?? e}`;
      if (!TRANSIENT.test(text) || i >= tries) throw e;
      warn(`${what}: ${e?.code || e?.message} (attempt ${i}/${tries}); a sleeping database can take a few seconds to wake. Retrying…`);
      await sleep(i * 3000);
    }
  }
}

try {
  const applied = await withRetry("Database", () => migrate(env, { log: (m) => console.log(`[deploy]   ${m}`) }));
  ok(applied.length ? `${applied.length} migration(s) applied on ${adminHost}` : `Database schema is up to date (${adminHost})`);
} catch (e) {
  stop(`Database migration failed: ${e?.message ?? e}`, [
    "Check DATABASE_ADMIN_URL (the owner connection string, e.g. Neon → Connect, pooling off).",
    "Nothing was half-applied: every migration runs in its own transaction.",
  ]);
}

// ── 3 · The app's own connection ────────────────────────────────────────────
try {
  appDatabaseUrl(env); // throws with a clear message when it cannot be built
  const info = await withRetry("App connection", () => checkAppConnection(env));
  if (info.role !== APP_ROLE || info.privileged) {
    stop(`The app connects as "${info.role}", which bypasses Row Level Security.`, [`It must connect as ${APP_ROLE}: remove DATABASE_URL so it is derived from DATABASE_ADMIN_URL.`]);
  }
  if (!(info.rls_tables > 0)) stop("Row Level Security is not active on any table; refusing to start.");
  ok(`App connects as ${info.role} · Row Level Security on ${info.rls_tables} tables · ${String(info.version).split(" ").slice(0, 2).join(" ")}`);
} catch (e) {
  stop(`The app cannot connect to the database: ${e?.message ?? e}`, [`Check DB_APP_PASSWORD; the role ${APP_ROLE} gets it during the migration step.`]);
}

// ── 3b · Upload storage ─────────────────────────────────────────────────────
if (env.STORAGE_DRIVER === "s3") {
  const cfg = s3ConfigFromEnv(env);
  try {
    await new S3Storage(cfg).selfTest();
    ok(`Upload storage works (bucket "${cfg.bucket}" at ${new URL(cfg.endpoint).host}: write, read, byte range, delete)`);
  } catch (e) {
    stop(`Upload storage check failed: ${e?.message ?? e}`, [
      "Check S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY,",
      "and that the bucket exists and the key may read, write and delete objects in it.",
    ]);
  }
}

// Verify the same SMTP credentials and TLS policy used by the app. No mail is sent.
try {
  const { default: nodemailer } = await import("nodemailer");
  const gmail = mailMode === "gmail";
  const port = gmail ? 465 : Number(env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: gmail ? "smtp.gmail.com" : env.SMTP_HOST, port, secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: gmail ? env.GMAIL_USER : env.SMTP_USER, pass: gmail ? env.GMAIL_APP_PASSWORD.replace(/\s+/g, "") : env.SMTP_PASS },
    connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  try { await transport.verify(); } finally { transport.close(); }
  ok("E-mail provider connection and login verified (no e-mail sent; sender approval and actual delivery still need testing)");
} catch (e) {
  stop(`E-mail provider check failed (code ${e?.code || "unknown"}).`, ["Check the SMTP credentials, sender approval and network port. No password or verification code was logged."]);
}

if (process.argv.includes("--check")) {
  ok("All checks passed (--check: not starting the web server).");
  process.exit(0);
}

// ── 4 · Next.js ─────────────────────────────────────────────────────────────
const port = String(Number(env.PORT) || 3000);
const host = env.HOST || "0.0.0.0";
ok(`Starting the web server on ${host}:${port} (checks took ${((Date.now() - started) / 1000).toFixed(1)} s)`);
process.chdir(APP_DIR);
const nextBin = path.join(APP_DIR, "node_modules", "next", "dist", "bin", "next");
process.argv = [process.execPath, nextBin, "start", "-H", host, "-p", port];
await import(pathToFileURL(nextBin).href);
