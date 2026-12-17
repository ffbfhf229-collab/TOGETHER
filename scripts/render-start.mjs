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
import { redactSecrets } from "../src/server/redact.mjs";
import { pathToFileURL } from "node:url";
import { APP_DIR, APP_ROLE, appDatabaseUrl } from "./lib/env.mjs";
import { migrate, checkAppConnection } from "./lib/database.mjs";
import releaseUrl from "./lib/release-url.cjs";
import { CloudinaryStorage } from "../src/server/cloudinary.mjs";
import { firebaseAuth } from "../src/server/firebase-provider.mjs";

const env = process.env;
const started = Date.now();
const out = (mark, msg) => console.log(redactSecrets(`[deploy] ${mark} ${msg}`));
const ok = (msg) => out("✓", msg);
const warn = (msg) => out("!", msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stop(title, lines = []) {
  out("✗", title);
  for (const l of lines) console.log(redactSecrets(`           ${l}`));
  console.log("[deploy]   See DEPLOY_RENDER.md → Troubleshooting.");
  process.exit(1);
}

// ── 1 · Configuration ───────────────────────────────────────────────────────
env.NODE_ENV = "production";
env.NEXT_TELEMETRY_DISABLED = "1";
if (!env.APP_URL && env.RENDER_EXTERNAL_URL) env.APP_URL = env.RENDER_EXTERNAL_URL;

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

// Production auth and persistent media use the owner's selected providers.
if (env.AUTH_PROVIDER !== "firebase") problems.push("AUTH_PROVIDER must be firebase on the public host.");
if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_API_KEY) problems.push("FIREBASE_PROJECT_ID and FIREBASE_API_KEY are required server environment values.");
if (env.FIREBASE_AUTH_EMULATOR_HOST) problems.push("Firebase emulator configuration is forbidden on the public host.");
try {
  const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON || "");
  if (account.project_id !== env.FIREBASE_PROJECT_ID || !account.private_key || !account.client_email) throw new Error();
} catch { problems.push("FIREBASE_SERVICE_ACCOUNT_JSON must contain the private service account for FIREBASE_PROJECT_ID. Never put it in frontend code."); }
if (env.STORAGE_DRIVER !== "cloudinary") problems.push("STORAGE_DRIVER must be cloudinary; temporary local uploads are forbidden.");
if (!["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"].every(key => env[key])) problems.push("Private Cloudinary environment credentials are required.");
const mailMode = "Firebase Authentication";
// General-purpose SMTP is not required: Firebase sends verification/reset mail.
if (env.SMTP_HOST || env.GMAIL_USER) warnings.push("General mail settings are present but are not used for Firebase authentication. No extra mail provider is required.");

// Payments
const stripeKey = env.STRIPE_SECRET_KEY || "";
if (/^(sk|rk)_live_/.test(stripeKey) && env.STRIPE_ALLOW_LIVE !== "1") {
  problems.push("STRIPE_SECRET_KEY is a LIVE key. This deployment is set up for test mode: use sk_test_… (or set STRIPE_ALLOW_LIVE=1 deliberately once you are ready to take real payments).");
}
// FREE needs none of this. A paid plan goes on sale only with the key, the webhook
// secret, its Product id and at least one Price id (checked again in Stripe at runtime).
const paidPlans = {
  "TOGETHER PREMIUM": ["STRIPE_PRODUCT_PREMIUM", ["STRIPE_PRICE_PREMIUM_MONTHLY", "STRIPE_PRICE_PREMIUM_YEARLY"]],
  "TOGETHER CLUB": ["STRIPE_PRODUCT_CLUB", ["STRIPE_PRICE_CLUB_MONTHLY", "STRIPE_PRICE_CLUB_YEARLY", "STRIPE_PRICE_CLUB"]],
};
const anyStripeId = Object.values(paidPlans).some(([product, prices]) => env[product] || prices.some((k) => env[k]));
if (stripeKey && !env.STRIPE_WEBHOOK_SECRET) {
  warnings.push("STRIPE_WEBHOOK_SECRET is empty: /api/stripe/webhook answers 503 and no paid plan is sold (everyone stays on FREE).");
}
for (const [name, [product, prices]] of Object.entries(paidPlans)) {
  const hasPrice = prices.some((k) => env[k]);
  if (stripeKey && env[product] && hasPrice) continue;
  if (stripeKey || anyStripeId) warnings.push(`${name} is not on sale: needs STRIPE_SECRET_KEY, ${product} and ${prices[0]}.`);
}
if (!stripeKey && !anyStripeId) warnings.push("Stripe is not configured: FREE only, paid plans show as not on sale yet.");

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
  const applied = await withRetry("Database", () => migrate(env, { log: (m) => console.log(redactSecrets(`[deploy]   ${m}`)) }));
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

// ── 3b · Real provider checks (no verification email is sent here) ───────────
try {
  await new CloudinaryStorage().selfTest();
  ok("Private Cloudinary upload/read/HEAD/range/delete and anonymous-access denial verified");
} catch {
  stop("Cloudinary private storage check failed.", ["Check the private credentials, account limits and authenticated raw asset support. No provider credential or signed delivery URL was logged."]);
}
try {
  await firebaseAuth().listUsers(1);
  ok("Firebase Authentication Admin access verified (email/password provider and actual email delivery still need testing)");
} catch {
  stop("Firebase Authentication provider check failed.", ["Check project ID, service account permissions and authentication setup. No private key was logged."]);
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
